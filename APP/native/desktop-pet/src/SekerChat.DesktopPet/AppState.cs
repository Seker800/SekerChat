namespace SekerChat.DesktopPet;

public sealed class AppState(LocalStorage storage)
{
    private const int RecentMessageLimit = 2000;
    private readonly HashSet<(string Group, string Message)> _seen = [];
    private readonly Queue<(string Group, string Message)> _recent = [];

    public IReadOnlyList<ConversationItem> Conversations { get; private set; } = [];
    public IEnumerable<ConversationItem> Alerts => Conversations.Where(item => !item.NotificationsMuted);
    public DesktopSettings Settings { get; private set; } = new();
    public DesktopUser? CurrentUser { get; private set; }
    public PetState PetState { get; private set; } = PetState.NotLoggedIn;
    public int TotalUnread => Conversations.Sum(item => item.UnreadCount);
    public int AlertUnread => Alerts.Sum(item => item.UnreadCount);
    public bool IsConnected { get; private set; }
    public bool IsDoNotDisturb { get; private set; }
    public DateTimeOffset? LastSync { get; private set; }

    public event Action? Changed;
    public event Action<bool>? StartupChanged;
    public event Action<string>? SaveFailed;
    public event Action<DesktopNotification>? NotificationRequested;
    public event Action<ConversationItem>? ConversationOpenRequested;

    public async Task InitializeAsync()
    {
        Settings = await storage.LoadSettingsAsync();
        Changed?.Invoke();
    }

    public void ApplyBrowserSnapshot(BrowserSessionSnapshot snapshot)
    {
        if (CurrentUser is not null && snapshot.User.Id != CurrentUser.Id)
        {
            ClearBrowserSession();
        }
        CurrentUser = snapshot.User;
        LastSync = DateTimeOffset.Now;
        IsDoNotDisturb = snapshot.IsDnd ?? DndPolicy.IsActive(snapshot.User.DndUntil);

        // Events provide notification details only. Never add them to authoritative unread counts.
        var batches = snapshot.Messages.Where(IsNewMessage).ToLookup(message => message.GroupId);
        var previous = Conversations.Where(item => item.IsImportant).Select(item => item.GroupId).ToHashSet();
        var conversations = new List<ConversationItem>();
        var notifications = new List<DesktopNotification>();
        foreach (var group in snapshot.Groups.Where(group => group.UnreadCount > 0)
                     .OrderByDescending(group => group.UpdatedAt))
        {
            var batch = batches[group.Id];
            var priority = batch.LastOrDefault(message => MessagePolicy.IsImportant(message, snapshot.User.Id));
            var item = new ConversationItem(snapshot.User.Id, group.Id, group.Name, group.IsDM,
                group.UnreadCount, group.NotificationsMuted, priority != null || previous.Contains(group.Id));
            conversations.Add(item);
            var message = priority ?? batch.LastOrDefault();
            if (message is null || group.NotificationsMuted || IsDoNotDisturb) continue;
            var preview = Settings.HideMessageContent ? "发来一条新消息" : BuildPreview(message);
            notifications.Add(new(item, batch.Count(), $"{message.SenderName ?? item.GroupName}：{preview}",
                priority != null, snapshot.Silent));
        }
        Conversations = conversations;
        RecomputeState();
        foreach (var notification in notifications.OrderByDescending(item => item.IsImportant))
        {
            NotificationRequested?.Invoke(notification);
        }
    }

    private bool IsNewMessage(MessagePayload message)
    {
        var key = (message.GroupId, message.MessageId);
        if (string.IsNullOrWhiteSpace(message.MessageId) || string.IsNullOrWhiteSpace(message.SenderId)
            || message.SenderId == CurrentUser?.Id || !_seen.Add(key)) return false;
        _recent.Enqueue(key);
        if (_recent.Count > RecentMessageLimit) _seen.Remove(_recent.Dequeue());
        return true;
    }

    public void SetConnected(bool connected)
    {
        IsConnected = connected;
        Changed?.Invoke();
    }

    public void ApplyPresenceChanged(string userId, bool isDoNotDisturb)
    {
        if (CurrentUser?.Id != userId) return;
        IsDoNotDisturb = isDoNotDisturb;
        RecomputeState();
    }

    public void OpenConversation(ConversationItem conversation)
    {
        // Only a later read receipt can clear unread. A click can fail or target a different account.
        if (conversation.UserId == CurrentUser?.Id) ConversationOpenRequested?.Invoke(conversation);
    }

    public async Task SaveSettingsAsync(DesktopSettings settings)
    {
        var previous = Settings;
        Settings = settings;
        if (previous.WebBaseUrl != settings.WebBaseUrl) ClearBrowserSession();
        RecomputeState();
        try
        {
            if (previous.StartWithWindows != settings.StartWithWindows)
                StartupChanged?.Invoke(settings.StartWithWindows);
            await storage.SaveSettingsAsync(settings);
        }
        catch (Exception ex) when (ex is System.IO.IOException or UnauthorizedAccessException or System.Security.SecurityException)
        {
            SaveFailed?.Invoke($"无法保存桌面设置：{ex.Message}");
        }
    }

    public void ClearBrowserSession()
    {
        CurrentUser = null;
        LastSync = null;
        _seen.Clear();
        _recent.Clear();
        Conversations = [];
        IsConnected = false;
        IsDoNotDisturb = false;
        RecomputeState();
    }

    public void MarkAuthenticationExpired() => ClearBrowserSession();

    private void RecomputeState()
    {
        PetState = PetStatePolicy.Compute(CurrentUser is not null, AlertUnread > 0, IsDoNotDisturb);
        Changed?.Invoke();
    }

    private static string BuildPreview(MessagePayload payload)
    {
        if (string.Equals(payload.MessageType, "text", StringComparison.OrdinalIgnoreCase))
        {
            var text = payload.Text?.Trim() ?? "发来一条新消息";
            return text.Length > 80 ? $"{text[..80]}…" : text;
        }
        return string.Equals(payload.MessageType, "image", StringComparison.OrdinalIgnoreCase)
            ? "发来一张图片"
            : "发来一个文件";
    }
}
