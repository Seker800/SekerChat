using Microsoft.Toolkit.Uwp.Notifications;

namespace SekerChat.DesktopPet;

public sealed class DesktopNotifications
{
    private readonly Dictionary<string, ConversationItem> _targets = [];
    private readonly Queue<string> _recent = new();
    private readonly AppState _state;
    private readonly Action<string> _report;
    private bool _available;

    public DesktopNotifications(AppState state, Action<string> report)
    {
        _state = state;
        _report = report;
        try
        {
            // A toast carries an opaque per-delivery key. Never reuse the tray's last target.
            ToastNotificationManagerCompat.OnActivated += args =>
                System.Windows.Application.Current?.Dispatcher.BeginInvoke(() =>
                {
                    if (_targets.Remove(args.Argument, out var target)) _state.OpenConversation(target);
                });
            _available = true;
        }
        catch (Exception ex)
        {
            report($"无法启用 Windows 通知：{ex.Message}");
        }
        state.Changed += () =>
        {
            if (state.CurrentUser is not null) return;
            _targets.Clear();
            _recent.Clear();
        };
        state.NotificationRequested += Show;
    }

    private void Show(DesktopNotification notification)
    {
        if (!_available) return;
        var target = notification.Conversation;
        var key = Guid.NewGuid().ToString("N");
        var title = notification.IsImportant ? $"重要消息 · {target.GroupName}" : target.GroupName;
        if (notification.Count > 1) title += $" · {notification.Count} 条";
        var builder = new ToastContentBuilder().AddArgument("open", key)
            .AddText(title).AddText(notification.Preview);
        if (notification.Silent) builder.AddAudio(new ToastAudio { Silent = true });
        try
        {
            var argument = "open=" + key;
            _recent.Enqueue(argument);
            if (_recent.Count > 256) _targets.Remove(_recent.Dequeue());
            _targets.Add(argument, target);
            builder.Show(toast => toast.ExpirationTime = DateTimeOffset.Now.AddHours(1));
        }
        catch (Exception ex)
        {
            _available = false;
            _report($"Windows 通知不可用，请通过托盘查看未读会话。{ex.Message}");
        }
    }
}
