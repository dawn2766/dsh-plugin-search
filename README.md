# 轻搜 · Light Search

DeepSeek Harness 的原生网页搜索与网页获取提供方。直接接入 `web_search` 和 `web_fetch`，保留 DSH 自带的来源卡片与网页展示，不需要启动 MCP 子进程、开新端口或安装运行时依赖。

## 开始使用

1. 在 DSH 的 **插件 → 添加插件** 中安装 npm 包 `@dawn2766/dsh-plugin-search`。需要 DSH `^0.4.0-alpha.1`、Node.js 22.1 或更新版本，桌面版使用内置运行时。
2. 打开 **插件 → 轻搜**，在插件详情页分别配置 **网页搜索** 和 **网页抓取**。拖动引擎左侧的六点手柄调整优先级，排在上面的引擎优先使用。松开后自动保存，拖动时按 Esc 取消。键盘用户可用 Tab 聚焦手柄，用 ↑ / ↓ 移动一位，Home / End 置顶或置底。开关可禁用不需要的引擎；未配置密钥的服务会自动跳过。
3. 插件将两项网页提供方的组合默认值设为 `dawn-search`。如果已有其他选择覆盖它，在 **插件 → 官方 → 网页搜索与获取** 下，将希望使用的提供方选为 **轻搜 · Light Search**，然后保存。也可以只替换其中一项。

## 引擎及默认顺序

| 能力 | 从左到右按优先级尝试 |
| --- | --- |
| 搜索 | Keenable → Exa → Tavily → Firecrawl → Keenable 免密 → Firecrawl 免密 |
| 抓取 | Keenable → Firecrawl → Tavily → Exa → 直接抓取 → Jina Reader |

前四家需自备 API Key。免密搜索使用服务商提供的公开接口，与同名的密钥接口分开控制。免密服务可能因 IP、地区、代理、额度或上游变化不可用。直接抓取只读取公开 HTTP(S) 文本或 HTML，不执行 JavaScript。

## 密钥与状态

- 点击引擎名称添加、替换、停用或删除密钥。支持换行、英文或中文逗号分隔的批量粘贴，每家最多 32 条。搜索和抓取共享该引擎的密钥，但分别记录最近一次结果。密钥只发往对应服务商的固定 HTTPS 接口。
- 每条密钥仅显示末四位和序号。**检测**针对当前选项卡，只调用指定密钥一次，不会轮换或回退；**检测已启用项**逐条运行，可停止后续请求。搜索探测使用 `example domain`，抓取探测使用 `https://example.com/`。检测会产生真实请求，可能消耗额度；打开或刷新页面不会发起检测。
- 正常请求也会更新状态。刷新可查看最近结果、时间、延迟和冷却截止时间。未检测不表示可用，超时、网络异常或无结果不表示密钥失效。状态在当前 Host 内存中维护，重启后回到未检测，不代表服务商剩余额度。
- 保留高优先级引擎，优先分配空闲密钥，同负载轮询；鉴权失败、额度不足或限流时冷却该密钥并尝试下一条，每家每次最多尝试 3 条。服务故障按引擎和能力分别退避；空结果或页面拒绝会切换引擎。搜索预算 10 秒、抓取 20 秒；相同配置下相同的在途请求合并，取消一个调用不会中断其他调用。不缓存查询结果。

## 数据边界

查询或网址会发给实际使用的引擎，包括失败后尝试的备用服务。只想本机读取时，在抓取页仅保留 **直接抓取**。请勿提交隐私查询、内网地址、带凭证或签名的 URL。插件拦截常见敏感参数、私有地址及受限域名，直连时校验 DNS 并固定连接地址。若本机代理将域名解析为 `198.18.0.0/15`，直连不会访问此地址，已启用的云端引擎仍可按域名尝试读取。网页内容始终是不可信外部数据。

配置和密钥作为 `dawn-search/pool` 记录由 DSH 凭证服务保管，不写入项目、插件清单或浏览器持久存储。不自动导入 SearchMCP、modsearch 或环境变量中的旧密钥。默认本地凭证服务依赖系统文件权限，不等同于加密保险库。卸载前可在插件详情页删除不再使用的密钥；从插件删除不会撤销服务商端的密钥。停用或移除插件会注销两个提供方，显式固定过提供方的用户请改选其他服务。

`light_search_settings` 工具可查询不含密钥尾号的状态、调整现有顺序或探测已启用的单条密钥。增删、替换和启用密钥或服务只在所有者设置界面操作。不要把密钥粘贴进聊天。此插件不注册 modsearch 的 `x_search` 或 `read_page`。

## 开发

```sh
npm run check
npm pack --dry-run
```

使用 Node 自带的测试框架；离线测试用内存存储、模拟响应和内存套接字，不读取个人密钥、不消耗云端额度。调度思路参考 SearchMCP，宿主直接使用 DSH 接口。

## English

Install `@dawn2766/dsh-plugin-search` from the DSH plugin manager. Open **Plugins → Light Search** and drag the six-dot handles to rank search and fetch separately. The top engine runs first. Drop to save or press Esc to cancel. With a handle focused, use ↑ / ↓ to move one position and Home / End for first or last. Under **Plugins → Official → Web search and fetch**, select **轻搜 · Light Search** and save if an existing selection overrides the bundle defaults.

Keenable, Exa, Tavily and Firecrawl support multiple keys. Keyless search uses Keenable Public and Firecrawl Free; fetch can use direct public HTTP(S) or Jina Reader. Each attempted service receives the query or public URL. Disable unwanted destinations. Anonymous access is subject to provider limits. Manual checks use a real request and may use credits. Keys live in the DSH credential store; per-operation observations and cooldowns live in memory. Never enter keys in chat. No runtime dependencies, sidecar processes or additional listening ports.
