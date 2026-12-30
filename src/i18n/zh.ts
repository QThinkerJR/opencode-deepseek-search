// 简体中文文案（现有界面文案的升格版，措辞尽量保持原样）。
//
// 键集合由 ./en.ts 的 `Key` 约束：缺键或多键都会编译失败。

import type { Messages } from "./en.ts"

export const zh = {
  // ---------- 侧边栏状态：完整措辞与窄宽度下的短式 ----------
  "state.loading": "正在读取…",
  "state.loadingShort": "正在读取…",
  "state.failed": "读取失败",
  "state.failedShort": "读取失败",
  "state.enabled": "已启用",
  "state.enabledShort": "已启用",
  "state.disabled": "已停用",
  "state.disabledShort": "已停用",
  "state.unpatched": "未接管内置 websearch",
  "state.unpatchedShort": "未接管",
  "state.missingKey": "未配置 API Key",
  "state.missingKeyShort": "缺 API Key",

  // ---------- 卡片上的可点击动作 ----------
  "action.disable": "停用",
  "action.enable": "启用",
  "action.release": "交还",
  "action.retry": "重试",
  "action.reset": "重置",
  "action.guide": "引导",

  // ---------- 桌面面板 ----------
  "panel.tooltip.refresh": "刷新用量",
  "panel.loading": "正在读取用量…",
  "panel.label.on": "停用",
  "panel.label.off": "启用",
  "panel.label.warn": "交还原生",
  "panel.label.error": "重试",
  "panel.label.idle": "重试",
  "panel.help.on": "停用接管，交还原生搜索",
  "panel.help.off": "启用由 DeepSeek 接管内置 websearch",
  "panel.help.warn": "交还原生搜索",
  "panel.reset": "统计清零",
  "panel.resetTitle": "清零{scope}统计?",
  "panel.resetDesc": "仅本机本地统计,清零后不可恢复。",
  "panel.resetConfirm": "清零",
  "panel.resetCancel": "取消",

  // ---------- 宿主 chrome：命令、菜单、toast、对话框 ----------
  "command.open": "DeepSeek: 打开统计面板",
  "command.toggle": "DeepSeek: 搜索接管与统计清零",
  "toast.openSessionFirst": "请先打开一个会话",
  "toast.statusMalformed": "状态数据格式不符",
  "toast.modeMalformed": "模式切换结果格式不符",
  "toast.resetMalformed": "重置响应异常。",
  "dialog.title": "DeepSeek 搜索",
  "dialog.enable": "启用",
  "dialog.enableDesc": "接管内置 websearch",
  "dialog.disable": "停用",
  "dialog.disableDesc": "把内置 websearch 交还宿主",
  "dialog.refresh": "刷新",
  "dialog.refreshDesc": "重新读取状态与统计",
  "dialog.guide": "API Key 配置引导",
  "dialog.guideDesc": "查看 DEEPSEEK_API_KEY 配置步骤",
  "dialog.reset": "统计清零",
  "dialog.resetDesc": "按周期清零本地使用统计",
  "dialog.resetScope": "清零{scope}",

  // ---------- deepseek_mode 输出 ----------
  "mode.report": "当前搜索后端: {mode}（来源: {source}）{suffix}",
  "mode.source.override": "deepseek_mode 开关，已持久化",
  "mode.source.config": "配置文件 options.mode",
  "mode.suffix.patched": " · 内置 websearch 已由 DeepSeek 接管",
  "mode.suffix.notPatched": " · 未找到内置 websearch 工具，实际未能接管",
  "mode.suffix.native": " · 内置 websearch 保持原生",
  "mode.notFound":
    "未找到内置 {tool} 工具，无法在运行时切换。" +
    '请改用配置文件把 options.mode 设为 "{mode}"。',
  "mode.configCleared": "已清除持久化开关，回到配置文件设置（{mode}）。",
  "mode.persisted":
    "已持久化：重启 OpenCode 后仍为 {mode}。" +
    '要恢复配置文件设置，调用 deepseek_mode 并传 mode: "config"。',
  "mode.statusOnly": "status 只读取当前模式，不做切换。",
  "mode.invalid": "mode 只能是 status / deepseek / native / config，收到：{raw}",
  "mode.missingKeyNote":
    "尚未检测到 DEEPSEEK_API_KEY，配置前 DeepSeek 搜索/抓取无法调用。" +
    "请前往 https://platform.deepseek.com/api_keys 获取 Key，设置 DEEPSEEK_API_KEY（或 options.apiKey）后重启 OpenCode。",

  // ---------- 缺失 API Key 空态引导 ----------
  "guide.title": "配置 DeepSeek API Key",
  "guide.summary": "配置 API Key 后即可启用网页搜索、图片搜索与干净 Markdown 抓取。",
  "guide.step1": "1. 前往获取 API Key：",
  "guide.step2": "2. 设置环境变量 {env}（或在 opencode.jsonc 中配置 {option}）：",
  "guide.step3": "3. 重启 OpenCode 后点击重新检测。",
  "guide.openKeys": "获取 API Key",
  "guide.copyEnv": "复制命令",
  "guide.recheck": "重新检测",
  "guide.copied": "已复制环境变量设置命令到剪贴板。",
  "guide.dialogBody":
    "1. 获取 API Key：{url}\n" +
    "2. 设置环境变量：\n" +
    "   {cmd}\n" +
    "   或在 opencode.jsonc 的插件 options 中配置：\n" +
    "   {configSnippet}\n" +
    "3. 重启 OpenCode，让新进程读取环境变量。",

  // ---------- 工具进度与记账提示 ----------
  "progress.fetch": "DeepSeek Fetch 抓取中: {url}",
  "progress.imageSearch": "DeepSeek 图片搜索中: {label}",
  "fetch.source": "来源: {url}",
  "usage.reset": "已清零本地统计。",
  "reset.done": "已清零{scope}统计。",
  "reset.invalid": "未知的重置周期:{raw}。",

  // ---------- deepseek_usage 报告 ----------
  "usage.report.title": "DeepSeek 用量（本地统计，按成功请求估算；当前模式 {mode}；单价 ¥{price}/1000 次）",
  "usage.report.line":
    "{label}: 搜索 {search} · 搜图 {image} · 抓取 {fetch} · 空/失 {skipped}（空结果 {empty} / 失败 {failed}）· 估算 {cost}",
  "usage.report.note": "说明：空结果与失败请求不计费；DeepSeek 以账号侧账单为准，本统计不含其他机器或其他工具的调用。",
  "usage.label.today": "今日",
  "usage.label.month": "本月",
  "usage.label.total": "累计",
  "usage.summary.line": "搜索 {search} · 搜图 {image} · 抓取 {fetch} · 空/失 {skipped} · {cost}",

  // ---------- 账户余额（卡片行与桌面端浮动提示） ----------
  "balance.label": "余额",
  "balance.breakdown": "赠金 {granted} · 充值 {topped}",

  // ---------- 错误信息 ----------
  "error.missingKey":
    "未配置 DeepSeek API Key：请先到 https://platform.deepseek.com/api_keys 获取 Key，然后设置环境变量 DEEPSEEK_API_KEY" +
    '（Windows PowerShell: [Environment]::SetEnvironmentVariable("DEEPSEEK_API_KEY","sk-...","User")；' +
    'macOS/Linux: export DEEPSEEK_API_KEY="sk-..."），' +
    '或在插件 options 中写 "apiKey": "{env:DEEPSEEK_API_KEY}"，然后重启 OpenCode。',
  "error.http.400":
    "DeepSeek 请求参数无效（400）{upstream}。搜索词需 1~10000 字符；Fetch 的 URL 需为合法的 http(s) 绝对地址。",
  "error.http.400.image":
    "DeepSeek 图片搜索参数无效（400）{upstream}。请检查搜索词、图片地址/格式（JPEG、PNG、GIF、WebP；10~8192 px；≤32 MiB）、区域坐标或内容审核策略。",
  "error.http.401": "DeepSeek API Key 无效（401）{upstream}。请检查 DEEPSEEK_API_KEY 环境变量或 options.apiKey。",
  "error.http.402": "DeepSeek 账户余额不足（402），失败请求不计费。请充值后重试。",
  "error.http.403": "DeepSeek Fetch 被目标站点安全策略拒绝（403）{upstream}。{hint}",
  "error.http.404": "DeepSeek 无法提取该链接的正文（404）{upstream}。请确认链接可访问。{hint}",
  "error.http.408": "DeepSeek 请求超时（408），已退避重试一次仍失败。请稍后重试。",
  "error.http.413": "DeepSeek 请求体过大（413）。请缩短输入。",
  "error.http.413.image": "DeepSeek 图片搜索请求体过大（413）。请确保单张图片不超过 32 MiB、请求体不超过 48 MiB。",
  "error.http.429": "DeepSeek 触发限速（429，账号级 Search 100 QPS / Fetch 25 QPS），已退避重试一次仍失败。请稍后再试。",
  "error.http.503.image": "DeepSeek 图片预处理服务繁忙（503），已退避重试一次仍失败。请稍后重试。",
  "error.http.5xx":
    "DeepSeek 服务端错误（{status}），已退避重试一次仍失败。可把插件 options.mode 改为 \"native\" 暂用原生搜索。",
  "error.http.other": "DeepSeek 请求失败（HTTP {status}）{upstream}",
  "error.http.fetchHint": " 可改用内置 webfetch 工具抓取该页面。",
  "error.parse": "DeepSeek 返回了无法解析的响应（HTTP {status}）。请稍后重试。",
  "error.aborted": "DeepSeek 请求已取消。",
  "error.timeout": "DeepSeek 请求超时（{seconds} 秒），请重试。",
  "error.network": "无法连接 {base}（网络错误：{message}）。请检查网络或代理设置。",
  "error.validate.queryEmpty": "搜索词为空：DeepSeek Search 需要非空 query（1~10000 字符）。",
  "error.validate.queryLong": "搜索词过长（{length} 字符，上限 {max}），请精简后重试。",
  "error.validate.imageSearchInput":
    "请提供搜索词 query（以文搜图），或提供一个图片来源：imageUrl / imagePath / imageBase64 / sessionImageIndex。",
  "error.validate.imageSourceConflict":
    "只能提供一个图片来源：请在 imageUrl、imagePath、imageBase64、sessionImageIndex 中四选一。",
  "error.validate.imageRegionWithoutImage": "region 仅用于以图搜图，请同时提供图片来源。",
  "error.validate.imageRegionInvalid":
    "region 坐标无效：x_min、y_min、x_max、y_max 须为 [0, 1] 内的有限数字，且满足 x_max > x_min、y_max > y_min。",
  "error.validate.imageCount": "count 必须是 1~50 之间的整数。",
  "error.validate.previewCount": "previewCount 必须是 0~5 之间的整数。",
  "error.validate.imageUrlScheme": "无效图片 URL：「{url}」。DeepSeek 图片搜索仅支持 http/https 绝对地址。",
  "error.validate.imageBase64Invalid": "无效的 Base64 图片数据，请提供纯标准 Base64 或 base64 data URL。",
  "error.validate.imageEmpty": "图片数据为空。",
  "error.validate.imageFormat": "不支持的图片格式：DeepSeek 图片搜索仅支持 JPEG、PNG、GIF、WebP。",
  "error.validate.imageCorrupt": "无法解析图片文件头尺寸，请确认图片文件完整。",
  "error.validate.imageTooLarge": "图片超过 {maxMiB} MiB 上限，请压缩或缩小尺寸后重试。",
  "error.validate.imageDimensions": "图片尺寸（{width}×{height} px）超出支持范围（单边 {min}~{max} px）。",
  "error.validate.imageReadFailed": "读取本地图片失败「{path}」：{message}。",
  "error.validate.sessionImageIndex": "sessionImageIndex 必须为非负整数（0 表示最新一张图片）。",
  "error.validate.sessionImageMissing":
    "未在当前会话找到编号为 {index} 的图片附件（当前可用 {available} 张）。请先在对话中粘贴/附加图片，或改传 imagePath/imageUrl。",
  "error.validate.requestTooLarge": "图片搜索请求体超过 48 MiB 上限。",
  "error.validate.urlScheme": "无效 URL：「{url}」。DeepSeek Fetch 仅支持 http/https 绝对地址。",
  "error.validate.urlLong": "URL 过长（{length} > {max} 字符）。",
  "error.validate.urlHost": "URL 缺少主机名：「{url}」。",
  "error.validate.urlUserinfo": "URL 不能包含用户名/密码（userinfo）。",
  "error.validate.urlParse": "无法解析 URL：「{url}」。",
  "error.fetch.truncated": "[DeepSeek Fetch 截断提示] 原文共 {raw} 字符，超出上限 {max}，此处仅保留前 {max} 字符。",
} satisfies Messages

/**
 * 用量行阶梯：按价值从高到低排列，同等价值再按宽度从宽到窄；每一条都是完整的一行。
 * 金额优先于文字与计数，因此删掉了不带金额的“纯文字”档——旧阶梯会为了更宽的
 * 纯文字行而把金额藏到 36 列。只带金额的一行不含计数，改由 status-view.ts 组装，
 * 并在最后一档之前尝试。
 */
export const zhUsageForms: readonly string[] = [
  "{label}  Search {search}  Fetch {fetch}  {cost}",
  "{label} Search {search} Fetch {fetch} {cost}",
  "{label}  {search}S  {fetch}F  {cost}",
  "{label}  {search}S  {fetch}F",
  "{label} {search}S",
]

/** 余额行阶梯：完整写法在前；`{amount}` 已含货币符号。 */
export const zhBalanceForms: readonly string[] = ["余额 {amount}"]

/** 缺 key 提示阶梯：最后一档仍然指明要设置什么。 */
export const zhHintForms: readonly string[] = [
  "设置 DEEPSEEK_API_KEY 后重启",
  "设置 API KEY 后重启",
  "设置 API KEY",
  "设置 KEY",
]

/** 终端侧边栏纯空态三行引导阶梯。 */
export const zhEmptyKeyGuideLines: readonly (readonly string[])[] = [
  ["1. 设置 DEEPSEEK_API_KEY", "设置 DEEPSEEK_API_KEY", "设置 API KEY", "设置 KEY"],
  ["2. platform.deepseek.com/api_keys", "2. platform.deepseek.com", "platform.deepseek.com", "deepseek.com", "获取Key"],
  ["3. 重启 OpenCode 生效", "3. 重启 OpenCode", "重启 OpenCode", "重启生效"],
]
