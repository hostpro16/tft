// MCP stdio server for the TFT hand layer.
// Usage: tft-hand-mcp [--dry] [--log path] [--profile path] [--trace id]
// Protocol: JSON-RPC 2.0, one message per line on stdin/stdout (MCP tools/list + tools/call).
// All hand actions are logged to data/logs/hand-flow.jsonl; stdout is reserved for MCP messages.
using System.Text;
using System.Text.Json.Nodes;
using TftAdvisor.Core.Hand;

namespace TftHand.Mcp;

internal static class Program
{
    private static string Flag(string[] args, string name)
    {
        for (int i = 0; i < args.Length; i++)
        {
            if (args[i] == name && i + 1 < args.Length) return args[i + 1];
        }
        return null;
    }

    public static async Task<int> Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        var dryRun = args.Contains("--dry") || TftPaths.DryRunEnv;
        var logFile = Flag(args, "--log") ?? TftPaths.DefaultFlowLog;
        var profileFile = Flag(args, "--profile");
        var traceId = Flag(args, "--trace") ?? FlowLog.MakeTraceId("mcp");

        var hand = new HandController(new HandOptions
        {
            LogFile = logFile,
            DryRun = dryRun,
            ProfileFile = profileFile,
            TraceId = traceId,
        });
        var ctx = McpServer.CreateMcpContext(hand, logFile, traceId);
        Console.Error.WriteLine($"[tft-hand][mcp] server {McpServer.ServerName} v{McpServer.ServerVersion} ready — dryRun={dryRun} log={logFile} trace={traceId}");
        Console.Error.Flush();

        string line;
        while ((line = await Console.In.ReadLineAsync().ConfigureAwait(false)) != null)
        {
            var text = line.Trim();
            if (text.Length == 0) continue;
            try
            {
                JsonNode parsed;
                try
                {
                    parsed = JsonNode.Parse(text);
                }
                catch
                {
                    WriteMessage(new JsonObject
                    {
                        ["jsonrpc"] = "2.0",
                        ["id"] = null,
                        ["error"] = new JsonObject { ["code"] = -32700, ["message"] = "Parse error" },
                    });
                    continue;
                }
                if (parsed is JsonArray batch)
                {
                    foreach (var m in batch)
                    {
                        var res = await McpServer.HandleMcpMessageAsync(m?.DeepClone(), ctx).ConfigureAwait(false);
                        if (res != null) WriteMessage(res);
                    }
                }
                else
                {
                    var res = await McpServer.HandleMcpMessageAsync(parsed, ctx).ConfigureAwait(false);
                    if (res != null) WriteMessage(res);
                }
            }
            catch (Exception e)
            {
                try { hand.Logger.Error("mcp.server.error", e); } catch { /* best-effort */ }
                Console.Error.WriteLine("[tft-hand][mcp] error: " + (string.IsNullOrEmpty(e.Message) ? e.ToString() : e.Message));
                Console.Error.Flush();
            }
        }

        try { hand.Stop("mcp stdin closed"); } catch { /* best-effort */ }
        return 0;
    }

    private static void WriteMessage(JsonObject msg)
    {
        Console.Out.Write(msg.ToJsonString(Js.Compact) + "\n");
        Console.Out.Flush();
    }
}
