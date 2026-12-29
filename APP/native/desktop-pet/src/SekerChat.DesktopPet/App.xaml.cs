using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Windows;
using Forms = System.Windows.Forms;

namespace SekerChat.DesktopPet;

public partial class App : System.Windows.Application
{
    private Mutex? _singleInstanceMutex;
    private EventWaitHandle? _activationEvent;
    private RegisteredWaitHandle? _activationRegistration;
    private Forms.NotifyIcon? _tray;
    private System.Drawing.Icon? _trayIcon;
    private DesktopPetMenu? _desktopPetMenu;
    private PetWindow? _petWindow;
    private SettingsWindow? _settingsWindow;
    private WebClientWindow? _webClient;

    // A single process-wide mode must be selected before WPF or the tray creates an HWND.
    static App() => Forms.Application.SetHighDpiMode(Forms.HighDpiMode.PerMonitorV2);

    public LocalStorage Storage { get; } = new();
    public AppState State { get; private set; } = null!;

    protected override async void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
        if (!AcquireSingleInstance())
        {
            Shutdown();
            return;
        }

        var hadWebViewData = Storage.HasWebViewData;
        State = new AppState(Storage);
        await State.InitializeAsync();

        _petWindow = new PetWindow(State);
        _webClient = new WebClientWindow(State, Storage);
        _webClient.Error += ReportError;
        _desktopPetMenu = new DesktopPetMenu(
            State,
            ShowWebClientAsync,
            OpenWebsiteInDefaultBrowser,
            ShowSettings,
            OpenDataDirectory,
            LogoutAsync,
            ExitAsync);
        CreateTray();
        WireEvents();
        _petWindow.SyncVisibility();

        await _webClient.InitializeAsync(State.Settings.WebBaseUrl);
        var shouldShowWebClient = DesktopStartupPolicy.ShouldShowWebClient(hadWebViewData);
#if DEBUG
        shouldShowWebClient |= e.Args.Any(arg =>
            string.Equals(arg, "--show-client", StringComparison.OrdinalIgnoreCase));
#endif
        if (shouldShowWebClient)
        {
            _webClient.ShowClient();
        }
    }

    public async Task ShowWebClientAsync()
    {
        if (_webClient is null)
        {
            return;
        }
        await _webClient.NavigateToWebsiteAsync(State.Settings.WebBaseUrl);
        _webClient.ShowClient();
    }

    public void OpenWebsiteInDefaultBrowser()
    {
        OpenUriInDefaultBrowser(new Uri(State.Settings.WebBaseUrl));
    }

    public void OpenConversationInDefaultBrowser(ConversationItem conversation)
    {
        var uri = MessagePolicy.BuildConversationUri(
            State.Settings.WebBaseUrl,
            conversation.GroupId,
            conversation.IsDM);
        OpenUriInDefaultBrowser(uri);
    }

    internal static void OpenUriInDefaultBrowser(Uri uri)
    {
        if (uri.Scheme is not ("http" or "https")) return;
        try
        {
            Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
        }
        catch (System.ComponentModel.Win32Exception ex)
        {
            ((App)Current).ReportError($"无法打开系统浏览器：{ex.Message}");
        }
    }

    public void ShowSettings()
    {
        _settingsWindow ??= new SettingsWindow(State, ApplyWebBaseUrlAsync);
        _settingsWindow.LoadFromState();
        _settingsWindow.Show();
        _settingsWindow.Activate();
    }

    private Task ApplyWebBaseUrlAsync(string webBaseUrl) =>
        _webClient?.NavigateToWebsiteAsync(webBaseUrl) ?? Task.CompletedTask;

    public void OpenDataDirectory()
    {
        Directory.CreateDirectory(Storage.DirectoryPath);
        Process.Start(new ProcessStartInfo(Storage.DirectoryPath)
        {
            UseShellExecute = true,
        });
    }

    public void ShowDesktopPetMenu()
    {
        _desktopPetMenu?.ShowAtCursor();
    }

    public async Task LogoutAsync()
    {
        if (_webClient is not null)
        {
            await _webClient.LogoutAsync();
        }
    }

    public Task ExitAsync()
    {
        _webClient?.CloseForExit();
        _tray?.Dispose();
        _desktopPetMenu?.Dispose();
        _trayIcon?.Dispose();
        _activationRegistration?.Unregister(null);
        _activationEvent?.Dispose();
        _singleInstanceMutex?.Dispose();
        Shutdown();
        return Task.CompletedTask;
    }

    protected override void OnSessionEnding(SessionEndingCancelEventArgs e)
    {
        // Windows restart/logoff does not go through the tray's Exit command.
        _webClient?.CloseForExit();
        base.OnSessionEnding(e);
    }

    protected override void OnExit(ExitEventArgs e)
    {
        _webClient?.CloseForExit();
        base.OnExit(e);
    }

    private bool AcquireSingleInstance()
    {
        const string mutexName = @"Local\SekerChatDesktopPet.SingleInstance";
        const string eventName = @"Local\SekerChatDesktopPet.Activate";
        _singleInstanceMutex = new Mutex(true, mutexName, out var created);
        if (!created)
        {
            try
            {
                EventWaitHandle.OpenExisting(eventName).Set();
            }
            catch
            {
            }
            return false;
        }

        _activationEvent = new EventWaitHandle(false, EventResetMode.AutoReset, eventName);
        _activationRegistration = ThreadPool.RegisterWaitForSingleObject(
            _activationEvent,
            (_, _) => Dispatcher.BeginInvoke(() =>
            {
                _ = ShowWebClientAsync();
            }),
            null,
            Timeout.Infinite,
            executeOnlyOnce: false);
        return true;
    }

    private void ReportError(string message) =>
        _tray?.ShowBalloonTip(4000, "SekerChat 软件版", message, Forms.ToolTipIcon.Warning);

    private void WireEvents()
    {
        State.StartupChanged += StartupManager.SetEnabled;
        State.SaveFailed += ReportError;
        State.ConversationOpenRequested += conversation =>
        {
            if (State.Settings.OpenInBrowser) OpenConversationInDefaultBrowser(conversation);
            else _webClient?.ShowConversation(conversation);
        };
        _ = new DesktopNotifications(State, ReportError);
    }

    private void CreateTray()
    {
        _trayIcon = LoadApplicationIcon();
        _tray = new Forms.NotifyIcon
        {
            Icon = _trayIcon,
            Text = "SekerChat 桌面消息助手",
            Visible = true,
            ContextMenuStrip = _desktopPetMenu?.Menu,
        };
        _tray.DoubleClick += async (_, _) =>
        {
            if (State.Settings.OpenInBrowser) OpenWebsiteInDefaultBrowser();
            else await ShowWebClientAsync();
        };
    }

    private static System.Drawing.Icon LoadApplicationIcon()
    {
        var executablePath = Environment.ProcessPath;
        if (!string.IsNullOrWhiteSpace(executablePath))
        {
            var icon = System.Drawing.Icon.ExtractAssociatedIcon(executablePath);
            if (icon is not null)
            {
                return icon;
            }
        }

        return (System.Drawing.Icon)System.Drawing.SystemIcons.Application.Clone();
    }
}
