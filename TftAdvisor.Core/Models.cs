using System.Text.Json.Serialization;

namespace TftAdvisor.Core;

public sealed class UnitEntry
{
    public string Name { get; set; }
    public double? Cost { get; set; }
    public double? Star { get; set; }
    [JsonPropertyName("items")] public List<string> Items { get; set; } = new();
}

public sealed class AugmentEntry
{
    public string Name { get; set; }
    public string Rarity { get; set; }
}

public sealed class TraitEntry
{
    public string Name { get; set; }
    public double? Count { get; set; }
}

public sealed class OrbEntry
{
    public double X { get; set; }
    public double Y { get; set; }
}

public sealed class ScoutedPlayer
{
    public string Name { get; set; }
    public List<string> Units { get; set; } = new();
    public List<string> Traits { get; set; } = new();
}

public sealed class GameState
{
    public string ScreenType { get; set; } = "planning";
    public double? Stage { get; set; }
    public double? Round { get; set; }
    public string RoundId { get; set; }
    public double? PlanningTimeLeftSec { get; set; }
    public double? Level { get; set; }
    public double? Xp { get; set; }
    public double? Gold { get; set; }
    public double? Hp { get; set; }
    public object Streak { get; set; }
    public List<UnitEntry> Shop { get; set; } = new();
    public List<UnitEntry> Board { get; set; } = new();
    public List<UnitEntry> Bench { get; set; } = new();
    public List<string> Items { get; set; } = new();
    public List<OrbEntry> Orbs { get; set; } = new();
    public List<AugmentEntry> AugmentsOffered { get; set; } = new();
    public List<string> AugmentsOwned { get; set; } = new();
    public List<TraitEntry> Traits { get; set; } = new();
    public ScoutedPlayer ScoutedPlayer { get; set; }
    public string Patch { get; set; }
    public bool? GameEnded { get; set; }
}

public sealed class AdviceAction
{
    public string Text { get; set; }
    public bool Urgent { get; set; }
}

public sealed class AdviceHeader
{
    public string RoundId { get; set; }
    public string RoundLabel { get; set; }
    public double? Stage { get; set; }
    public double? Round { get; set; }
    public string EstClock { get; set; }
    public double? EstElapsedSec { get; set; }
    public double? TimeLeftSec { get; set; }
    public double? Level { get; set; }
    public double? Gold { get; set; }
    public double? Hp { get; set; }
    public object Streak { get; set; }
    public string ScreenType { get; set; }
    public List<string> DecisionMoments { get; set; } = new();
}

public sealed class TempoInfo
{
    public string RoundId { get; set; }
    public string Type { get; set; }
    public bool IsPve { get; set; }
    public string NextAugment { get; set; }
    public string NextCarousel { get; set; }
    public string NextPve { get; set; }
    public double? BenchmarkLevel { get; set; }
}

public sealed class CandidateCarry
{
    public string Name { get; set; }
    public List<string> Items { get; set; } = new();
}

public sealed class FrameCandidate
{
    public string CompId { get; set; }
    public string Name { get; set; }
    public double Score { get; set; }
    public int Contest { get; set; }
    public List<string> Reasons { get; set; } = new();
    public double Top4Rate { get; set; }
    public double AvgPlace { get; set; }
    public string Levelling { get; set; }
    public List<string> Units { get; set; } = new();
    public CandidateCarry Carry { get; set; }
    public List<string> EarlyFrame { get; set; } = new();
}

public sealed class FrameInfo
{
    public bool Provisional { get; set; }
    public List<FrameCandidate> Candidates { get; set; } = new();
}

public sealed class CompBuild
{
    public List<string> Items { get; set; } = new();
    public double Count { get; set; }
    public double? Avg { get; set; }
}

public sealed class FinalCarry
{
    public string Name { get; set; }
    public double Cost { get; set; }
    public List<CompBuild> Builds { get; set; } = new();
}

public sealed class CompUnit
{
    public string Name { get; set; }
    public double Cost { get; set; }
    public string Target { get; set; }
}

public sealed class CompStats
{
    public double Top4Rate { get; set; }
    public double WinRate { get; set; }
    public double AvgPlace { get; set; }
    public double Count { get; set; }
}

public sealed class FinalCompInfo
{
    public string CompId { get; set; }
    public string Name { get; set; }
    public string CompName { get; set; }
    public string Levelling { get; set; }
    public bool Locked { get; set; } = true;
    public CompStats Stats { get; set; } = new();
    public List<CompUnit> Units { get; set; } = new();
    public FinalCarry Carry { get; set; }
    public List<string> EarlyFrame { get; set; } = new();
    public double RollLevel { get; set; }
    public List<string> Reasons { get; set; } = new();
}

public sealed class AugmentPick
{
    public string Id { get; set; }
    public string Name { get; set; }
    public bool Known { get; set; }
    public string Rarity { get; set; }
    public string Tier { get; set; }
    public double Score { get; set; }
    public double CompFit { get; set; }
    public double Synergy { get; set; }
    public string Verdict { get; set; } = "avoid";
    public string Why { get; set; }
    public bool Econ { get; set; }
    public List<string> Tags { get; set; } = new();
}

public sealed class AugmentAdvice
{
    public string RoundId { get; set; }
    public bool Critical { get; set; }
    public string Note { get; set; }
    public List<AugmentPick> Picks { get; set; } = new();
}

public sealed class LobbyScouted
{
    public string Player { get; set; }
    public string CompId { get; set; }
    public string CompName { get; set; }
    public List<string> Units { get; set; } = new();
    public string RoundId { get; set; }
}

public sealed class ContestedComp
{
    public string CompId { get; set; }
    public string Name { get; set; }
    public int Players { get; set; }
}

public sealed class OpenComp
{
    public string CompId { get; set; }
    public string Name { get; set; }
    public double Score { get; set; }
}

public sealed class LobbyInfo
{
    public List<LobbyScouted> Scouted { get; set; } = new();
    public List<ContestedComp> Contested { get; set; } = new();
    public List<OpenComp> OpenComps { get; set; } = new();
    public List<string> Notes { get; set; } = new();
}

public sealed class ScoutInfo
{
    public bool Need { get; set; }
    public string Reason { get; set; } = "";
}

public sealed class MetaInfo
{
    public string Patch { get; set; }
    public string Set { get; set; }
    public long? SyncedAt { get; set; }
}

public sealed class Advice
{
    public AdviceHeader Header { get; set; } = new();
    public List<string> Warnings { get; set; } = new();
    public List<AdviceAction> Actions { get; set; } = new();
    public TempoInfo Tempo { get; set; } = new();
    public FrameInfo Frame { get; set; } = new();
    public AugmentAdvice Augment { get; set; }
    public LobbyInfo Lobby { get; set; } = new();
    public ScoutInfo Scout { get; set; } = new();
    public object ScoutEntry { get; set; }
    public FinalCompInfo FinalComp { get; set; }
    public string PivotNote { get; set; }
    public MetaInfo Meta { get; set; } = new();
}

public sealed class LobbyEntry
{
    public string Player { get; set; }
    public List<string> Units { get; set; } = new();
    public string CompId { get; set; }
    public string CompName { get; set; }
    public int Hit { get; set; }
    public long SeenAt { get; set; }
    public string RoundId { get; set; }
}

public sealed class HistoryItem
{
    public long At { get; set; }
    public string RoundId { get; set; }
    public string ScreenType { get; set; }
    public double? Level { get; set; }
    public double? Gold { get; set; }
    public double? Hp { get; set; }
    public string TopCompId { get; set; }
    public List<string> OfferedAugments { get; set; } = new();
}

public sealed class SessionState
{
    public string Id { get; set; }
    public long StartedAt { get; set; }
    public Dictionary<string, LobbyEntry> Lobby { get; set; } = new();
    public List<string> OwnedAugments { get; set; } = new();
    public string ChosenCompId { get; set; }
    public long? LastScoutAt { get; set; }
    public List<HistoryItem> History { get; set; } = new();
    public string OpencodeSessionId { get; set; }
    public long UpdatedAt { get; set; }
}
