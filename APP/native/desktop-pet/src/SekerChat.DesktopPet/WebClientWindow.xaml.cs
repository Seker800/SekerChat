using System.IO;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Web.WebView2.Core;
using Wpf.Ui.Controls;
using WebView = Microsoft.Web.WebView2.Wpf.WebView2;

namespace SekerChat.DesktopPet;

public partial class WebClientWindow : FluentWindow
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
    };

    private readonly AppState _state;
    private readonly LocalStorage _storage;
    private readonly WebClientNavigationState _navigationState = new();
    private WebView Browser { get; set; } = new();
    private readonly SemaphoreSlim _opening = new(1, 1);
    private readonly DispatcherTimer _savePosition = new() { Interval = TimeSpan.FromMilliseconds(500) };
    private WindowPlacement? _placement;
    private bool _positioned;
    private bool _maximized;
    private bool _initialized;
    private bool _replaceBrowser;
    private bool _recovering;
    private bool _loggingOut;
    private DateTimeOffset _lastRecovery;
    private ulong _navigationId;
    private bool _allowClose;
    private bool _bootstrapHidden;
    private string _webBaseUrl = "";
    private string? _bridgeScriptId;

    public event Action<string>? Error;

    public WebClientWindow(AppState state, LocalStorage storage)
    {
        InitializeComponent();
        _state = state;
        _storage = storage;
        BrowserHost.Children.Add(Browser);
        _placement = state.Settings.ClientPlacement;
        _maximized = _placement?.Maximized == true;
        _state.Changed += UpdateConnectionStatus;
        LocationChanged += (_, _) => TrackPosition();
        SizeChanged += (_, _) => TrackPosition();
        StateChanged += (_, _) => TrackPosition();
        _savePosition.Tick += async (_, _) =>
        {
            _savePosition.Stop();
            if (_placement != null && _placement != _state.Settings.ClientPlacement)
                await _state.SaveSettingsAsync(_state.Settings with { ClientPlacement = _placement });
        };
#if DEBUG
        ShowInTaskbar = true;
#endif
    }

    public Task InitializeAsync(string webBaseUrl) => NavigateToWebsiteAsync(webBaseUrl);

    public async Task NavigateToWebsiteAsync(string webBaseUrl)
    {
        await _opening.WaitAsync();
        try
        {
            if (_allowClose) return;
            var normalized = WebBridgeScript.NormalizeWebBaseUrl(webBaseUrl);
            var changed = _webBaseUrl != normalized;
            _webBaseUrl = normalized;
            if (!_initialized || _replaceBrowser)
            {
                await BootstrapWindowHandleAsync();
                if (_allowClose) return;
                if (_replaceBrowser)
                {
                    BrowserHost.Children.Clear();
                    Browser.Dispose();
                    Browser = new WebView();
                    BrowserHost.Children.Add(Browser);
                    _bridgeScriptId = null;
                    _replaceBrowser = false;
                }
                _initialized = false;
                Browser.DefaultBackgroundColor = System.Drawing.Color.FromArgb(255, 30, 31, 34);
                Directory.CreateDirectory(_storage.WebViewDataPath);
                var environment = await CoreWebView2Environment.CreateAsync(null, _storage.WebViewDataPath);
                if (_allowClose) return;
                var options = environment.CreateCoreWebView2ControllerOptions();
                options.ProfileName = "Default";
                options.IsInPrivateModeEnabled = false;
                await Browser.EnsureCoreWebView2Async(environment, options);
                if (_allowClose) return;
                ConfigureBrowser();
                _initialized = true;
            }
            if (changed || _bridgeScriptId == null) await ConfigureBridgeAsync();
            if (_allowClose) return;
            var core = Browser.CoreWebView2;
            if (_navigationState.ShouldNavigate(normalized, core.Source))
            {
                ShowLoading();
                _navigationState.NavigationStarting(normalized);
                core.Navigate(normalized);
            }
        }
        catch (Exception ex)
        {
            _replaceBrowser = true;
            ShowFailure(ex is WebView2RuntimeNotFoundException
                ? "请安装 Microsoft Edge WebView2 Runtime，再重试。" : ex.Message);
        }
        finally
        {
            FinishHiddenBootstrap();
            _opening.Release();
        }
    }

    public void ShowClient()
    {
        _bootstrapHidden = false;
        ShowActivated = true;
        ShowInTaskbar = true;
        Opacity = 1;
        if (!_positioned)
        {
            new System.Windows.Interop.WindowInteropHelper(this).EnsureHandle();
            ScreenPlacement.Restore(this, _placement, pet: false);
            _positioned = true;
        }
        if (WindowState == WindowState.Minimized || !IsVisible)
            WindowState = _maximized ? WindowState.Maximized : WindowState.Normal;
        Show();
        if (WindowState == WindowState.Normal)
        {
            ScreenPlacement.Snap(this, pet: false);
            TrackPosition();
        }
        Activate();
    }

    public void ShowConversation(ConversationItem conversation)
    {
        ShowClient();
        if (!_initialized || _replaceBrowser || _loggingOut || _state.CurrentUser?.Id != conversation.UserId) return;
        try
        {
            var core = Browser.CoreWebView2;
            if (!WebBridgeScript.IsTrustedSource(_webBaseUrl, core.Source)) return;
            core.PostWebMessageAsJson(JsonSerializer.Serialize(new
            {
                kind = "open", userId = conversation.UserId, groupId = conversation.GroupId, isDM = conversation.IsDM,
            }));
        }
        catch (Exception ex)
        {
            Error?.Invoke($"无法打开会话：{ex.Message}");
        }
    }

    public async Task LogoutAsync()
    {
        if (!_initialized || _replaceBrowser || Browser.CoreWebView2 is null)
        {
            await NavigateToWebsiteAsync(_state.Settings.WebBaseUrl);
            if (!_initialized || _replaceBrowser)
            {
                ShowClient();
                return;
            }
        }

        if (_state.CurrentUser is null)
        {
            await NavigateToWebsiteAsync(_state.Settings.WebBaseUrl);
            ShowClient();
            return;
        }
        if (Browser.CoreWebView2 is not { } core)
        {
            ShowFailure("网页进程尚未就绪，请重试。");
            ShowClient();
            return;
        }
        _loggingOut = true;
        try
        {
            core.CookieManager.DeleteAllCookies();
            if (WebBridgeScript.IsTrustedSource(_webBaseUrl, core.Source))
                await Browser.ExecuteScriptAsync("try { localStorage.clear(); sessionStorage.clear(); } catch {}");
            _state.ClearBrowserSession();
            core.Navigate(_webBaseUrl);
        }
        catch (Exception ex)
        {
            _loggingOut = false;
            ShowFailure($"无法完成退出登录：{ex.Message}");
        }
        ShowClient();
    }

    public void CloseForExit()
    {
        if (_allowClose) return;
        _allowClose = true;
        _savePosition.Stop();
        _state.Changed -= UpdateConnectionStatus;
        Browser.Dispose();
        Close();
    }

    private async Task BootstrapWindowHandleAsync()
    {
        if (IsVisible)
        {
            return;
        }
        _bootstrapHidden = true;
        ShowActivated = false;
        ShowInTaskbar = false;
        Opacity = 0;
        if (!_positioned)
        {
            Left = -32000;
            Top = -32000;
        }
        Show();
        await Dispatcher.InvokeAsync(() => { }, DispatcherPriority.Loaded);
    }

    private void FinishHiddenBootstrap()
    {
        if (!_bootstrapHidden)
        {
            return;
        }
        _bootstrapHidden = false;
        Hide();
        Opacity = 1;
        ShowActivated = true;
    }

    private void ConfigureBrowser()
    {
        var core = Browser.CoreWebView2;
        core.Settings.AreDevToolsEnabled =
#if DEBUG
            true;
#else
            false;
#endif
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsPasswordAutosaveEnabled = true;
        core.Settings.IsGeneralAutofillEnabled = true;
        core.Settings.AreBrowserAcceleratorKeysEnabled = true;
        core.DownloadStarting += OnDownloadStarting;
        var owner = Browser;
        core.WebMessageReceived += (sender, args) =>
        {
            if (owner == Browser) OnWebMessageReceived(sender, args);
        };
        core.NavigationStarting += (_, args) =>
        {
            _navigationId = args.NavigationId;
            _navigationState.NavigationStarting(args.Uri);
            _state.SetConnected(false);
        };
        core.NavigationCompleted += (_, args) =>
        {
            if (_allowClose || args.NavigationId != _navigationId || _replaceBrowser) return;
            _loggingOut = false;
            _navigationState.NavigationCompleted(args.IsSuccess);
            if (!args.IsSuccess)
            {
                if (args.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                    ShowFailure($"网页加载失败：{args.WebErrorStatus}");
                return;
            }
            LoadingOverlay.Visibility = Visibility.Collapsed;
            BrowserHost.Visibility = Visibility.Visible;
        };
        core.HistoryChanged += (_, _) =>
        {
            BackMenuItem.IsEnabled = core.CanGoBack;
            ForwardMenuItem.IsEnabled = core.CanGoForward;
        };
        core.NewWindowRequested += (_, args) =>
        {
            args.Handled = true;
            if (!Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri) ||
                uri.Scheme is not ("https" or "http")) return;
            if (WebBridgeScript.IsTrustedSource(_webBaseUrl, args.Uri))
            {
                core.Navigate(args.Uri);
                ShowClient();
            }
            else if (args.IsUserInitiated)
            {
                App.OpenUriInDefaultBrowser(uri);
            }
        };
        core.ProcessFailed += (_, args) =>
        {
            if (_allowClose || owner != Browser) return;
            var kind = args.ProcessFailedKind;
            if (kind is not (CoreWebView2ProcessFailedKind.BrowserProcessExited
                or CoreWebView2ProcessFailedKind.RenderProcessExited)) return;
            _replaceBrowser |= kind == CoreWebView2ProcessFailedKind.BrowserProcessExited;
            _navigationState.ProcessFailed();
            _state.SetConnected(false);
            // Dispose or reload only after WebView2 has left its event callback.
            Dispatcher.BeginInvoke(() => _ = RecoverAsync());
        };
    }

    private async Task RecoverAsync()
    {
        if (_allowClose || _recovering) return;
        if (DateTimeOffset.UtcNow - _lastRecovery < TimeSpan.FromSeconds(30))
        {
            ShowFailure("网页进程连续退出，请手动重试。");
            return;
        }
        _lastRecovery = DateTimeOffset.UtcNow;
        _recovering = true;
        try
        {
            ShowLoading();
            if (_replaceBrowser) await NavigateToWebsiteAsync(_webBaseUrl);
            else Browser.CoreWebView2.Reload();
        }
        catch (Exception ex)
        {
            _replaceBrowser = true;
            ShowFailure(ex.Message);
        }
        finally { _recovering = false; }
    }

    private void ShowLoading()
    {
        LoadingOverlay.Visibility = Visibility.Visible;
        LoadingTitle.Text = "正在打开 SekerChat";
        LoadingHint.Text = "正在连接服务器";
        LoadingBar.Visibility = Visibility.Visible;
        RecoveryActions.Visibility = Visibility.Collapsed;
    }

    private void ShowFailure(string message)
    {
        _navigationState.ProcessFailed();
        _state.SetConnected(false);
        BrowserHost.Visibility = Visibility.Collapsed;
        LoadingOverlay.Visibility = Visibility.Visible;
        LoadingTitle.Text = "暂时无法打开 SekerChat";
        LoadingHint.Text = message;
        LoadingBar.Visibility = Visibility.Collapsed;
        RecoveryActions.Visibility = Visibility.Visible;
        if (!IsVisible || _bootstrapHidden) Error?.Invoke(message);
    }

    private async void OnDownloadStarting(object? sender, CoreWebView2DownloadStartingEventArgs args)
    {
        using var deferral = args.GetDeferral();
        try
        {
            // Leave the WebView2 event callback before opening a modal native dialog.
            var accepted = await Dispatcher.InvokeAsync(() =>
            {
                var dialog = new Microsoft.Win32.SaveFileDialog
                {
                    Title = "选择下载保存位置",
                    FileName = Path.GetFileName(args.ResultFilePath),
                    InitialDirectory = Browser.CoreWebView2.Profile.DefaultDownloadFolderPath,
                    Filter = "所有文件 (*.*)|*.*",
                    AddExtension = false,
                    OverwritePrompt = true,
                };
                if (dialog.ShowDialog(this) != true) return false;
                args.ResultFilePath = dialog.FileName;
                Browser.CoreWebView2.Profile.DefaultDownloadFolderPath = Path.GetDirectoryName(dialog.FileName)!;
                return true;
            });
            args.Cancel = !accepted;
            // Keep WebView2's download progress UI available after choosing the path.
            args.Handled = false;
        }
        catch (Exception exception)
        {
            args.Cancel = true;
            Error?.Invoke($"无法开始下载：{exception.Message}");
        }
        finally
        {
            deferral.Complete();
        }
    }

    private async Task ConfigureBridgeAsync()
    {
        var core = Browser.CoreWebView2;
        if (_bridgeScriptId is not null)
        {
            core.RemoveScriptToExecuteOnDocumentCreated(_bridgeScriptId);
        }
        _bridgeScriptId = await core.AddScriptToExecuteOnDocumentCreatedAsync(
            WebBridgeScript.Build(_webBaseUrl));
    }

    private void OnWebMessageReceived(
        object? sender,
        CoreWebView2WebMessageReceivedEventArgs args)
    {
        if (_loggingOut || _allowClose || _replaceBrowser ||
            !WebBridgeScript.IsTrustedSource(_state.Settings.WebBaseUrl, args.Source) ||
            !WebBridgeScript.IsTrustedSource(_webBaseUrl, args.Source))
        {
            return;
        }

        try
        {
            using var document = JsonDocument.Parse(args.WebMessageAsJson);
            var root = document.RootElement;
            var kind = root.GetProperty("kind").GetString();
            switch (kind)
            {
                case "snapshot":
                    _state.ApplyBrowserSnapshot(root.Deserialize<BrowserSessionSnapshot>(JsonOptions)
                        ?? throw new JsonException("缺少会话摘要。"));
                    break;
                case "connection":
                    _state.SetConnected(root.GetProperty("connected").GetBoolean());
                    break;
                case "auth":
                    if (!root.GetProperty("authenticated").GetBoolean())
                    {
                        _state.MarkAuthenticationExpired();
                    }
                    break;
                case "bridge_error":
                    Error?.Invoke(root.GetProperty("message").GetString() ?? "网页桥接异常");
                    break;
            }
        }
        catch (Exception exception)
        {
            Error?.Invoke($"无法读取网页消息：{exception.Message}");
        }
    }

    private void TrackPosition()
    {
        if (!_positioned || !IsVisible || _bootstrapHidden || WindowState == WindowState.Minimized) return;
        _maximized = WindowState == WindowState.Maximized;
        if (!_maximized) _placement = ScreenPlacement.Capture(this);
        else if (_placement != null) _placement = _placement with { Maximized = true };
        _savePosition.Stop();
        _savePosition.Start();
    }

    private void UpdateConnectionStatus()
    {
        var user = _state.CurrentUser;
        var connected = user != null && _state.IsConnected;
        var text = user == null ? "请先登录" :
            $"{user.DisplayName ?? user.Email} · {(connected ? "消息已连接" : "消息未连接")} · 同步 {_state.LastSync:HH:mm:ss}";
        SetConnectionStatus(text, connected);
    }

    private void Back_Click(object sender, RoutedEventArgs e)
    {
        if (!_replaceBrowser && Browser.CoreWebView2?.CanGoBack == true)
        {
            Browser.CoreWebView2.GoBack();
        }
    }

    private void Forward_Click(object sender, RoutedEventArgs e)
    {
        if (!_replaceBrowser && Browser.CoreWebView2?.CanGoForward == true)
        {
            Browser.CoreWebView2.GoForward();
        }
    }

    private async void Refresh_Click(object sender, RoutedEventArgs e)
    {
        _lastRecovery = default;
        if (!_initialized || _replaceBrowser || RecoveryActions.IsVisible)
            await NavigateToWebsiteAsync(_state.Settings.WebBaseUrl);
        else Browser.CoreWebView2.Reload();
    }

    private void Settings_Click(object sender, RoutedEventArgs e) =>
        ((App)System.Windows.Application.Current).ShowSettings();

    private void More_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not FrameworkElement { ContextMenu: { } menu } target)
        {
            return;
        }
        menu.PlacementTarget = target;
        menu.Placement = PlacementMode.Bottom;
        menu.IsOpen = true;
    }

    private void Hide_Click(object sender, RoutedEventArgs e) => Hide();

    private void SetConnectionStatus(string text, bool connected)
    {
        ConnectionText.Text = text;
        ConnectionText.ToolTip = text;
        ConnectionDot.Background = new SolidColorBrush(
            connected
                ? System.Windows.Media.Color.FromRgb(59, 165, 93)
                : System.Windows.Media.Color.FromRgb(240, 178, 50));
    }

    protected override void OnClosing(System.ComponentModel.CancelEventArgs e)
    {
        if (_allowClose)
        {
            return;
        }
        e.Cancel = true;
        Hide();
    }
}
