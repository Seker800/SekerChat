using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using Screen = System.Windows.Forms.Screen;

namespace SekerChat.DesktopPet;

// Screen bounds, cursor positions and SetWindowPos use physical pixels on PerMonitorV2.
internal static class ScreenPlacement
{
    public static WindowPlacement Capture(Window window)
    {
        var screen = Screen.FromHandle(new WindowInteropHelper(window).Handle);
        var area = screen.WorkingArea;
        var position = window.PointToScreen(default);
        var dpi = VisualTreeHelper.GetDpi(window);
        return new(screen.DeviceName,
            (position.X - area.Left) / Math.Max(1, area.Width - window.Width * dpi.DpiScaleX),
            (position.Y - area.Top) / Math.Max(1, area.Height - window.Height * dpi.DpiScaleY),
            window.Width, window.Height);
    }

    public static void Restore(Window window, WindowPlacement? saved, bool pet)
    {
        var screen = Screen.AllScreens.FirstOrDefault(s => s.DeviceName == saved?.Screen)
            ?? Screen.PrimaryScreen ?? Screen.FromHandle(new WindowInteropHelper(window).Handle);
        var area = screen.WorkingArea;
        if (Screen.FromHandle(new WindowInteropHelper(window).Handle).DeviceName != screen.DeviceName)
            Move(window, area.Left, area.Top);
        var dpi = VisualTreeHelper.GetDpi(window);
        if (!pet)
        {
            window.Width = Math.Max(window.MinWidth, Math.Min(saved?.Width ?? window.Width, area.Width / dpi.DpiScaleX));
            window.Height = Math.Max(window.MinHeight, Math.Min(saved?.Height ?? window.Height, area.Height / dpi.DpiScaleY));
        }
        var x = Math.Max(0, area.Width - window.Width * dpi.DpiScaleX);
        var y = Math.Max(0, area.Height - window.Height * dpi.DpiScaleY);
        Move(window, area.Left + (saved != null ? Math.Clamp(saved.X, 0, 1) * x : pet ? Math.Max(0, x - 24) : x / 2),
            area.Top + (saved != null ? Math.Clamp(saved.Y, 0, 1) * y : pet ? Math.Max(0, y - 24) : y / 2));
    }

    public static void Snap(Window window, bool pet)
    {
        var area = Screen.FromHandle(new WindowInteropHelper(window).Handle).WorkingArea;
        var dpi = VisualTreeHelper.GetDpi(window);
        var point = window.PointToScreen(default);
        double Bound(double value, double start, double end, double scale)
        {
            if (end <= start || value <= start + (pet ? 24 * scale : 0)) return start;
            if (value >= end - (pet ? 24 * scale : 0)) return end;
            return value;
        }
        Move(window, Bound(point.X, area.Left, area.Right - window.Width * dpi.DpiScaleX, dpi.DpiScaleX),
            Bound(point.Y, area.Top, area.Bottom - window.Height * dpi.DpiScaleY, dpi.DpiScaleY));
    }

    public static void Move(Window window, double x, double y)
    {
        const uint noSizeOrActivation = 0x0001 | 0x0004 | 0x0010;
        SetWindowPos(new WindowInteropHelper(window).Handle, 0, (int)Math.Round(x), (int)Math.Round(y),
            0, 0, noSizeOrActivation);
    }

    [DllImport("user32.dll")]
    private static extern bool SetWindowPos(nint hwnd, nint after, int x, int y, int width, int height, uint flags);
}
