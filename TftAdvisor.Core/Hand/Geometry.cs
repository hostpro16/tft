// Pure coordinate contract for the hand layer (brain_eye_hand docs/ARCHITECTURE.md §3).
// All hand coordinates are (u, v) in [0, 1] relative to the game window CLIENT area (top-left origin).
using System.Text.Json.Nodes;

namespace TftAdvisor.Core.Hand;

public sealed class ClientRect
{
    public double Left { get; set; }
    public double Top { get; set; }
    public double Width { get; set; }
    public double Height { get; set; }

    public ClientRect() { }
    public ClientRect(double left, double top, double width, double height)
    {
        Left = left; Top = top; Width = width; Height = height;
    }

    public JsonObject ToJson() => new()
    {
        ["left"] = Left,
        ["top"] = Top,
        ["width"] = Width,
        ["height"] = Height,
    };
}

public sealed class FrameClient
{
    public double Width { get; set; }
    public double Height { get; set; }

    public FrameClient() { }
    public FrameClient(double width, double height) { Width = width; Height = height; }
}

public readonly struct ScreenPoint
{
    public int X { get; }
    public int Y { get; }

    public ScreenPoint(int x, int y) { X = x; Y = y; }

    public JsonObject ToJson() => new() { ["x"] = X, ["y"] = Y };
}

public sealed class UVPoint
{
    public double U { get; set; }
    public double V { get; set; }
    public JsonObject ToJson() => new() { ["u"] = U, ["v"] = V };
}

public sealed class SelfTestPoint
{
    public double U { get; set; }
    public double V { get; set; }
    public ScreenPoint Pixel { get; set; }
    public UVPoint Back { get; set; }
    public double[] ErrorPx { get; set; }

    public JsonObject ToJson() => new()
    {
        ["u"] = U,
        ["v"] = V,
        ["pixel"] = Pixel.ToJson(),
        ["back"] = Back.ToJson(),
        ["errorPx"] = Js.Numbers(ErrorPx[0], ErrorPx[1]),
    };
}

public static class HandGeometry
{
    public const int HandGeometrySchema = 1;

    public static bool InUnitRange(double v) => double.IsFinite(v) && v >= 0 && v <= 1;

    public static (double u, double v) ValidateUV(double u, double v)
    {
        if (!InUnitRange(u) || !InUnitRange(v))
            throw new HandError("target_out_of_bounds", $"(u,v) phải trong [0,1] — nhận ({Js.Num(u)}, {Js.Num(v)})");
        return (u, v);
    }

    public static ClientRect ValidateClient(ClientRect client)
    {
        if (client == null || !double.IsFinite(client.Left) || !double.IsFinite(client.Top) || !(client.Width > 0) || !(client.Height > 0))
            throw new HandError("invalid_client_rect", "Client rect không hợp lệ", new JsonObject { ["client"] = client?.ToJson() });
        return client;
    }

    /// <summary>(u,v) in client area -> integer screen pixel inside client bounds.</summary>
    public static ScreenPoint UvToScreen(ClientRect client, double u, double v)
    {
        ValidateClient(client);
        ValidateUV(u, v);
        var x = Math.Min(client.Left + client.Width - 1, Math.Max(client.Left, client.Left + Math.Floor(u * client.Width)));
        var y = Math.Min(client.Top + client.Height - 1, Math.Max(client.Top, client.Top + Math.Floor(v * client.Height)));
        return new ScreenPoint((int)x, (int)y);
    }

    /// <summary>Screen pixel -> (u,v) center-of-pixel normalized coordinate (inverse of UvToScreen within 1 px).</summary>
    public static UVPoint ScreenToUV(ClientRect client, double x, double y)
    {
        ValidateClient(client);
        return new UVPoint
        {
            U = Math.Max(0, Math.Min(1, (x - client.Left + 0.5) / client.Width)),
            V = Math.Max(0, Math.Min(1, (y - client.Top + 0.5) / client.Height)),
        };
    }

    /// <summary>Optional stale-frame check: expected client size from the eye frame must match current client size.</summary>
    public static bool AssertFrameMatches(FrameClient frameClient, ClientRect currentClient)
    {
        if (frameClient == null) return true;
        var fw = frameClient.Width;
        var fh = frameClient.Height;
        double? cw = currentClient?.Width;
        double? ch = currentClient?.Height;
        if (fw != cw || fh != ch)
        {
            var details = new JsonObject
            {
                ["expected"] = Js.Arr(Js.NumNode(fw), Js.NumNode(fh)),
                ["actual"] = Js.Arr(
                    cw.HasValue ? Js.NumNode(cw.Value) : null,
                    ch.HasValue ? Js.NumNode(ch.Value) : null),
            };
            throw new HandError("stale_frame", $"Stale frame: frame {Js.Num(fw)}x{Js.Num(fh)} != client hiện tại {fmt(cw)}x{fmt(ch)}", details);
        }
        return true;

        static string fmt(double? n) => n.HasValue ? Js.Num(n.Value) : "undefined";
    }

    public static string AspectOf(double width, double height)
    {
        static double Gcd(double a, double b) => b != 0 ? Gcd(b, a % b) : a;
        var d = Gcd(width, height);
        if (d == 0) d = 1;
        return $"{Js.Round(width / d)}:{Js.Round(height / d)}";
    }

    public static JsonObject ProfileFingerprint(string game = "tft", double? width = null, double? height = null, double hudScale = 100)
    {
        var aspect = width.HasValue && height.HasValue && width.Value != 0 && height.Value != 0
            ? AspectOf(width.Value, height.Value)
            : "unknown";
        return new JsonObject
        {
            ["game"] = game,
            ["aspect"] = aspect,
            ["hud_scale"] = hudScale,
        };
    }

    /// <summary>Round-trip self-test points (center + near corners) for calibration sanity checks.</summary>
    public static List<SelfTestPoint> SelfTestPoints(ClientRect client)
    {
        ValidateClient(client);
        var uvs = new (double u, double v)[]
        {
            (0.5, 0.5), (0.02, 0.02), (0.98, 0.02), (0.02, 0.98), (0.98, 0.98),
        };
        var output = new List<SelfTestPoint>();
        foreach (var (u, v) in uvs)
        {
            var p = UvToScreen(client, u, v);
            var back = ScreenToUV(client, p.X, p.Y);
            output.Add(new SelfTestPoint
            {
                U = u,
                V = v,
                Pixel = p,
                Back = back,
                ErrorPx = new[]
                {
                    Math.Abs(back.U * client.Width - u * client.Width),
                    Math.Abs(back.V * client.Height - v * client.Height),
                },
            });
        }
        return output;
    }
}
