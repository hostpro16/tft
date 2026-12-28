namespace TftAdvisor.Core;

public static class Prompts
{
    public static string BuildParsePrompt(Kb kb = null)
    {
        return "Read this TFT screenshot. Return ONLY valid JSON, no markdown:\n" +
            "{\"screenType\":\"planning|augment_choice|carousel|combat|scout|other\",\"roundId\":\"x-y\",\"level\":0,\"gold\":0,\"hp\":0,\"timeLeftSec\":0,\"shop\":[\"shop units left-to-right, null if empty\"],\"board\":[\"my units on board\"],\"bench\":[\"bench units left-to-right; chest=Rương\"],\"items\":[\"unassigned items in left item column top-down\"],\"augmentsOffered\":[{\"name\":\"\",\"rarity\":\"\"}],\"augmentsOwned\":[],\"traits\":[],\"scoutedPlayer\":null,\"orbs\":[{\"x\":0,\"y\":0}]}\n" +
            "Rules: screenType=planning if shop+timer+units idle (including PvE 1-x); combat only if really fighting (damage numbers/banner Giao Tranh). Units in English as shown. shop exactly 5 slots left-to-right with null. augmentsOffered only on 3-card augment choice. scout=viewing other board; carousel=units in a ring, no shop -> board/bench []; game over -> {\"screenType\":\"other\"}. orbs=all loot orbs on arena (not UI), center coords 0-1000 (x=px/1.28, y=py/0.7). Never invent; unsure -> null/[].";
    }

    public static string BuildScoutPrompt(Kb kb = null)
    {
        return "Đây là ảnh màn hình TFT lúc đang SOI (xem) bàn của một người chơi KHÁC trong lobby. Chỉ trả về MỘT JSON hợp lệ (không markdown, không giải thích):\n" +
            "{\"isScout\": true|false, \"playerName\": string|null, \"units\": [\"tướng trên board người đó\"], \"traits\": [\"trait đang bật của người đó\"]}\n\n" +
            "Quy tắc:\n" +
            "- Nếu ảnh là bàn của NGƯỜI KHÁC (không thấy shop/thanh mua tướng của mình, hoặc đang mở bảng xem người khác): isScout = true; liệt kê tướng trên board người đó (tên tiếng Anh như trong ảnh), traits (tiếng Việt/Anh như thấy), playerName nếu thấy tên.\n" +
            "- Nếu ảnh là bàn của CHÍNH MÌNH (có shop, thanh vàng của mình) hoặc không phải màn hình TFT: {\"isScout\": false, \"playerName\": null, \"units\": [], \"traits\": []}.\n" +
            "- KHÔNG BỊA tướng.";
    }
}
