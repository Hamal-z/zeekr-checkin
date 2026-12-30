# 极氪签到 · Shadowrocket 运维小抄

> 生成时间：2026-12-09　设备：iPhone（北京时间）　工具：Shadowrocket
> 方案：手机本地运行（真实 IP），每天 10:00–10:59 随机一个时间点签到 1 次。

---

## 一、整体方案

- **运行端**：iPhone + Shadowrocket（模块里跑 JS 脚本），不走 GitHub、不用服务器。
- **定时**：每天 10 点这一小时里**20 个不规律候选分钟**（0,5,6,10,12,16,19,22,26,28,30,33,37,39,43,46,50,51,56,58），按「日期 + 种子」哈希选 1 个，**命中后再随机延迟 0~59 秒**，其余触发秒退 —— **每天只签到 1 次**。
- **兜底补签**：11:00–23:30 每半小时一条兜底 cron + 23:58 最后一次；**只有当天还没完成时才跑**（早上忘开 VPN、晚点开也能补）。
- **步数**：每月按 SHA1 日期随机挑 **13 天“高步数日”**（报 19000~22000 → 约 317~367g 减碳；`WALKTHRESHOLD=300` → 攒够 300g 就领 → 当日「登录领极值」+1Kr，月封顶 10Kr → 13 天足够拿满）；其余天报 3000~8000（低调自然）。`POLL=1`（有条件）：有领取时复查——领完 300g 能量球后等延迟到账的「减碳达成 1Kr」极值出现并自动领；没领取的轮次立刻退出。
- **Token**：抓取一次后存手机本地，脚本自动使用；**HTTPS 解密已关**（省电，不影响签到）。

---

## 二、当前配置清单

| 项目 | 值 |
|---|---|
| 配置文件 | `sr_top500_banlist_ad.conf`（Johnshall 维护，黑名单 + 去广告） |
| 配置更新地址 | `https://johnshall.github.io/Shadowrocket-ADBlock-Rules-Forever/sr_top500_banlist_ad.conf` |
| 全局路由 | **配置**（按规则分流） |
| 规则模块 | GMOogway `direct_list` / `proxy_list` → **已停用**（用 Johnshall 配置自带规则即可） |
| 签到模块 | `Hamal-z/zeekr-checkin` 的 `configs/shadowrocket.module` |
| 模块固定地址 | `https://raw.githubusercontent.com/Hamal-z/zeekr-checkin/c281213ca7ab86079c7b7d1cacb8180f57f2b662/configs/shadowrocket.module` |
| 脚本固定版本 | `https://raw.githubusercontent.com/Hamal-z/zeekr-checkin/db41fe62ad40d7ada66e5fd382857c00832eb4c5/dist/zeekr.js` |
| 定时规则 | `cronexp="7,19,33,44,56 10 * * *"` |
| 步数 | 每月随机 13 天 19000~22000；其余 3000~8000 |
| Token 存储 | Shadowrocket 本地持久化存储，键名 `zeekr_val`，有效期至 **2027/3/12** |
| HTTPS 解密(MITM) | **已关**（省电；签到不依赖它） |

**分流效果**：国内网站 + 能直连的境外站 → 直连（不走节点，省电）；只有黑名单里“被墙”的站 → 走节点；广告 → 拦截；极氪 → 直连（配置默认 direct + 模块强制 zeekr 直连）。

---

## 三、日常操作

- **看今天跑没跑**：到点手机通知（成功会显示“签到成功/步数/领取”）。
- **手动补跑一次**：模块 → 编辑「极氪签到」→ 把 `cronexp` 临时改成“当前时间 +2 分钟”（如 `38 18 * * *`）→ 保存等通知 → **测完改回 `7,19,33,44,56 10 * * *`**。
- **更新分流规则**：配置 → 使用配置 / 编译配置（Johnshall 每天自动重建，保持最新）。
- **更新签到模块**：模块 → 「更新模块」；或删掉旧的、用上面的固定地址重新添加。

---

## 四、到期 / 异常处理（重点）

### 1）Token 过期或换账号（最常见）
**现象**：通知里出现「缺少 Token / 登录已失效」，或接口返回 401。
**处理**：
1. 打开 HTTPS 解密：配置 ⓘ → HTTPS 解密 → 确认开启（证书若没信任，重新安装并到「设置 → 通用 → 关于本机 → 证书信任设置」打开）；
2. 打开极氪 App，随便进个页面**下拉刷新**；
3. 收到「抓到 Token」通知即成功（Token 已自动存入本地）；
4. 再把 HTTPS 解密**关掉**省电。

> 只在需要抓新 Token 时才开 HTTPS 解密；平时关着不影响签到。

### 2）某天没自动签到
依次检查：
- 有没有在 **10:00–10:56** 这段时间让 Shadowrocket 的 VPN 开着（cron 依赖它在运行）；
- 「极氪签到」模块是否启用；
- `cronexp` 是否还是 `7,19,33,44,56 10 * * *`（别停在测试用的临时时间）；
- Shadowrocket 是否被系统清掉后台 / VPN 被 iOS 断开。

### 3）个别“被墙”的站打不开
黑名单是“只有名单里的被墙站才走代理”，偶尔漏网会打不开。可临时把 **全局路由 → 代理** 打开一下；或改用 `sr_cnip_ad.conf`（国内外划分，国外一律代理，翻墙更稳）。

### 4）换手机 / 重装 Shadowrocket / 清数据
- Token 会丢：重新走第 1 条抓一次；
- 模块要重新加（用上面的固定地址）；
- 配置要重新导入（用 Johnshall 地址）。


### 5）Spotify 开 VPN 后听不了
原因：分流配置把 `spotify.com` 判为「代理」，开 VPN 时接口走境外节点，播放失败。
处理：加「Spotify 直连」模块（`configs/spotify.module`），把 Spotify 全域名改为 DIRECT；开启后续航正常、且不耗节点流量。

---

## 五、关键地址汇总

- 签到模块（固定版）：`https://raw.githubusercontent.com/Hamal-z/zeekr-checkin/c281213ca7ab86079c7b7d1cacb8180f57f2b662/configs/shadowrocket.module`
- 签到脚本（固定版）：`https://raw.githubusercontent.com/Hamal-z/zeekr-checkin/db41fe62ad40d7ada66e5fd382857c00832eb4c5/dist/zeekr.js`
- 分流配置：`https://johnshall.github.io/Shadowrocket-ADBlock-Rules-Forever/sr_top500_banlist_ad.conf`
- 脚本上游：`https://github.com/m20104600/zeekr-checkin`（你的 fork：`Hamal-z/zeekr-checkin`）

> 固定到某个 commit 的意义：即使上游/仓库后续改动，你也只跑这一版，避免供应链风险。

---

## 六、风险与注意

- **VPN 只需在 10:00–10:56 开着**，其余时间开不开随意；黑名单模式=默认直连，很省电。
- **步数上报是伪造数据**，比单纯签到风险略高；如想更保守可把默认改成 `off`（可再让我改）。
- 只操作**自己的账号**；不要商业化、不要代挂别人；此类自动化可能违反极氪用户协议，账号风险自负。
- 极氪直连已保证：配置末尾 `FINAL,direct` + 模块 `DOMAIN-SUFFIX,zeekrlife.com,DIRECT`。

---

## 七、变更记录（2026-12-09）

1. 从 GitHub Actions（机房 IP）方案迁移到 **iPhone + Shadowrocket 手机本地**方案（真实 IP，风险更低）。
2. 修复 Shadowrocket 桥接报错 `self type check failed`（`$httpClient` 改为成员调用）。
3. 步数：每月随机 13 天报 19000~22000（>300g → WALKTHRESHOLD=300 领 → 每日极值 1Kr，月 10）；其余天 3000~8000。
4. 定时改为 **每天 10:00–10:59 共 20 个不规律候选分钟，按日期哈希选 1 个 + 命中后随机 0~59 秒**。
5. 分流配置换成 Johnshall 维护的 `sr_top500_banlist_ad.conf`（黑名单+去广告）。
6. 停用 GMOogway `direct_list` / `proxy_list` 模块（避免与黑名单配置重复、抵消省电）。
7. 抓 Token 成功后关闭 HTTPS 解密省电。
8. 加 11:00–23:30 兜底补签 cron（当天没完成才跑），解决早上忘开 VPN 漏签。
