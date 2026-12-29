using System.Text.Json;

namespace SekerChat.DesktopPet;

public static class WebBridgeScript
{
    private const string OriginPlaceholder = "'__SEKERCHAT_ORIGIN__'";

    public static string Build(string webBaseUrl)
    {
        var origin = GetOrigin(webBaseUrl);
        return ScriptTemplate.Replace(
            OriginPlaceholder,
            JsonSerializer.Serialize(origin),
            StringComparison.Ordinal);
    }

    public static bool IsTrustedSource(string webBaseUrl, string? source)
    {
        if (!Uri.TryCreate(source, UriKind.Absolute, out var sourceUri))
        {
            return false;
        }
        return string.Equals(
            GetOrigin(webBaseUrl),
            sourceUri.GetLeftPart(UriPartial.Authority),
            StringComparison.OrdinalIgnoreCase);
    }

    public static string NormalizeWebBaseUrl(string webBaseUrl)
    {
        if (
            !Uri.TryCreate(webBaseUrl.Trim(), UriKind.Absolute, out var uri)
            || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
        {
            throw new InvalidOperationException("网页地址无效，请填写以 http:// 或 https:// 开头的完整地址。");
        }
        return uri.GetLeftPart(UriPartial.Authority).TrimEnd('/');
    }

    private static string GetOrigin(string webBaseUrl) =>
        new Uri(NormalizeWebBaseUrl(webBaseUrl)).GetLeftPart(UriPartial.Authority);

    private static readonly string ScriptTemplate = ReadScript();

    private static string ReadScript()
    {
        using var stream = typeof(WebBridgeScript).Assembly.GetManifestResourceStream("DesktopBridge.js")
            ?? throw new InvalidOperationException("缺少桌面桥接脚本。");
        using var reader = new System.IO.StreamReader(stream);
        return reader.ReadToEnd();
    }
}
