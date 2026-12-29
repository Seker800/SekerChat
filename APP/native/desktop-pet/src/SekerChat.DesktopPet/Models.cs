namespace SekerChat.DesktopPet;

public enum PetState
{
    Normal,
    Message,
    DoNotDisturb,
    NotLoggedIn,
}

public sealed record DesktopSettings
{
    public const int CurrentSettingsVersion = 1;
    public int SettingsVersion { get; init; }
    public string WebBaseUrl { get; init; } = "http://localhost:5173";
    public bool AlwaysOnTop { get; init; } = true;
    public bool ClickThrough { get; init; }
    public bool MessageWakeMode { get; init; }
    public bool PetHidden { get; init; }
    public bool OpenInBrowser { get; init; }
    public WindowPlacement? PetPlacement { get; init; }
    public WindowPlacement? ClientPlacement { get; init; }
    public bool HideMessageContent { get; init; } = true;
    public bool StartWithWindows { get; init; }
    public double PetScale { get; init; } = 0.5;
    public double? Left { get; init; }
    public double? Top { get; init; }

    public static DesktopSettings Migrate(DesktopSettings settings) =>
        settings.SettingsVersion < CurrentSettingsVersion
            ? settings with { SettingsVersion = CurrentSettingsVersion, MessageWakeMode = false }
            : settings;
}

public sealed record DesktopUser
{
    public required string Id { get; init; }
    public required string Email { get; init; }
    public string? DisplayName { get; init; }
    public string Role { get; init; } = "MEMBER";
    public DateTimeOffset? DndUntil { get; init; }
}

public sealed record BrowserSessionSnapshot
{
    public required DesktopUser User { get; init; }
    public bool? IsDnd { get; init; }
    public bool Silent { get; init; }
    public List<MessagePayload> Messages { get; init; } = [];
    public List<BrowserGroupSummary> Groups { get; init; } = [];
}

public sealed record BrowserGroupSummary
{
    public required string Id { get; init; }
    public required string Name { get; init; }
    public bool IsDM { get; init; }
    public bool NotificationsMuted { get; init; }
    public int UnreadCount { get; init; }
    public DateTimeOffset UpdatedAt { get; init; }
}

public sealed record MessagePayload
{
    public string MessageId { get; init; } = "";
    public string GroupId { get; init; } = "";
    public string SenderId { get; init; } = "";
    public string MessageType { get; init; } = "text";
    public string? Text { get; init; }
    public List<string> MentionedUserIds { get; init; } = [];
    public string? ReplySenderId { get; init; }
    public string? SenderName { get; init; }
}

public sealed record ConversationItem(
    string UserId, string GroupId, string GroupName, bool IsDM, int UnreadCount,
    bool NotificationsMuted, bool IsImportant);

public sealed record DesktopNotification(
    ConversationItem Conversation, int Count, string Preview, bool IsImportant, bool Silent);

public sealed record WindowPlacement(
    string Screen, double X, double Y, double Width, double Height, bool Maximized = false);
