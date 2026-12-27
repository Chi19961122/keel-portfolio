namespace Chi.TradeLog.Api.Filters;

/// <summary>
/// 標記某個非 GET 端點**允許**示範帳號呼叫，豁免於 <see cref="DemoAccountWriteFilter"/> 的封鎖。
/// <para>
/// <b>加這個標記等於在唯讀展示模式上開一個洞，請當成資安變更看待。</b>
/// 只有「不修改任何業務資料、但示範帳號必須能用」的端點才適用——目前僅權杖換發
/// （<c>POST /api/auth/refresh</c>）：它是 POST 但只換發權杖，擋掉會讓示範工作階段
/// 在權杖到期後直接死掉，訪客看到的是無預警登出。
/// </para>
/// <para>
/// 豁免清單已釘在 <c>DemoAccountWriteFilterTests</c>——新增標記會讓該測試紅，
/// 強迫有人真的看過這個決定。<b>不要為了讓某個功能「動起來」而順手加上。</b>
/// </para>
/// </summary>
[AttributeUsage(AttributeTargets.Method | AttributeTargets.Class)]
public sealed class AllowDemoAccountAttribute : Attribute
{
}
