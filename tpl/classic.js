/**
 * 极氪汽车每日自动签到 · 多客户端通用版
 * 适用：Quantumult X（[task_local]）/ Loon / Stash / Surge / Node.js / 青龙（单账号）
 * 零依赖：SHA1、base64 全部用纯 JS 实现，不依赖 crypto / Buffer / fetch
 *
 * ── 用法 ──────────────────────────────────────────────────────────────
 * 1) 本地脚本：把 Token 填进下面的 ZEEKR_DEFAULT_CONFIG
 * 2) 远程脚本（推荐，Token 不进公网）：Token 走客户端参数
 *      QX    : script 的 # 参数（# 后面不会发到服务器）
 *      Loon  : argument="ZEEKR_TOKEN=*** xxx,ZEEKR_TAG=凌晨场"
 *      Stash : argument: '{"ZEEKR_TOKEN":"Bearer xxx","ZEEKR_TAG":"凌晨场"}'
 *      Surge : argument=%ZEEKR_TOKEN%;%ZEEKR_TAG% 或 argument="ZEEKR_TOKEN=*** xxx"
 * 2b) 或者完全不填 Token —— 配一条抓取规则（见 configs/），打开极氪 App 点一下：
 *      手机端自动把 Authorization 存进客户端持久化存储（键名 zeekr_val），
 *      并弹一条通知；通知里带完整 Token，**青龙没法自动抓，复制那行过去即可**。
 *      不想在通知里显示 Token：CAPSHOW=0（仍会存起来，定时任务照常用）。
 * 3) 参数：MODE=all|sign|claim  POLL=0|1  WAITS=45,60,75  SETTLE=180  MAX=600
 *          STEPS=10000|off    TAG=凌晨场    LIKE=1    NOTIFY=0    CAPSHOW=0    VERBOSE=1
 *          WALKTHRESHOLD=2000（积攒门槛，0/off 关闭）；跨天保留及有效期尚待验证。
 *          前缀 ZEEKR_ 可有可无，大小写不敏感
 *
 * ── 为什么默认「只查一轮」────────────────────────────────────────────
 * 极氪的碎片/能量球是异步入账的（任务做完后 1~3 分钟才可领）。
 * 各客户端对脚本执行时长有限制，所以这里默认快跑（约 10~20 秒）：
 *   cron A：MODE=all    （签到 + 步数 + 任务 + 领一轮）
 *   cron B：MODE=claim  （10 分钟后只领取，收掉延迟入账的部分）
 * 客户端超时足够宽（Loon/Stash/Egern/青龙 可设 300~600 秒）时，
 * 也可以只留一条 cron，用 POLL=1 让脚本自己轮询到领完。
 */

/* ── 也可以直接把参数写在这里（本地脚本用法；远程脚本千万别写 Token！） ── */
var ZEEKR_DEFAULT_CONFIG = {
  ZEEKR_STEPS: "19000-22000", // 由 zeekrStepPlanRange 每月随机10天计划覆盖（其余天3000-8000）
  ZEEKR_WALKTHRESHOLD: "300", // 能量球攒够 300g 就领 → 当日「登录领极值」+1Kr（月封顶10）
  ZEEKR_POLL: "1", // 有领取时再复查（等 300g 能量球领完，追加领「减碳达成 1Kr」极值）；没领到东西就立刻退出
  ZEEKR_MAX: "480", // 领取阶段最多轮询 480 秒
  ZEEKR_SETTLE: "120", // 最后一次领取后至少观察 120 秒
  // ZEEKR_TOKEN: "Bearer eyJhbGciOi...",
  // ZEEKR_MODE: "all",
  // ZEEKR_TAG: "凌晨场",
  // ZEEKR_POLL: "0",
  // ZEEKR_STEPS: "10000",   // 或 "off"
};

/* ================= 以下为逻辑，一般不需要修改 ================= */

/*__CORE__*/

/* ================= 运行时适配（QX / Loon / Stash / Surge / Node） ============ */

(function () {
  var isNode =
    typeof process !== "undefined" &&
    process.versions &&
    !!process.versions.node;
  var hasTask =
    typeof $task !== "undefined" && $task && typeof $task.fetch === "function";
  var hasHttpClient =
    typeof $httpClient !== "undefined" && $httpClient !== null;
  var platform = "Node";
  if (hasTask) platform = "Quantumult X";
  else if (hasHttpClient) {
    if (
      typeof $environment !== "undefined" &&
      $environment &&
      ($environment["stash-build"] || $environment["stash-version"])
    )
      platform = "Stash";
    else if (typeof $loon !== "undefined") platform = "Loon";
    else platform = "Loon/Stash/Surge";
  } else if (!isNode) platform = "未知客户端";

  function merge(target, obj) {
    if (!obj || typeof obj !== "object") return target;
    for (var k in obj) {
      if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
      var val = obj[k];
      if (val === undefined || val === null || val === "") continue;
      target[k] = val;
    }
    return target;
  }

  function parseArgString(str) {
    var out = {};
    str = String(str).trim();
    if (!str) return out;
    if (str.charAt(0) === "{") {
      try {
        var o = JSON.parse(str);
        if (o && typeof o === "object") return o;
      } catch (e) {}
    }
    var parts = str.split(/[&\n\r]+/);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].trim();
      if (!p) continue;
      var idx = p.indexOf("=");
      var key = idx < 0 ? p : p.slice(0, idx).trim();
      var val = idx < 0 ? "1" : p.slice(idx + 1).trim();
      try {
        val = decodeURIComponent(val);
      } catch (e2) {}
      if (key) out[key] = val;
    }
    return out;
  }

  var env = {};
  merge(env, ZEEKR_DEFAULT_CONFIG);

  // Node / 青龙：环境变量
  if (isNode && process.env) {
    for (var pe in process.env) {
      if (!Object.prototype.hasOwnProperty.call(process.env, pe)) continue;
      if (/^ZEEKR/i.test(pe)) env[pe] = process.env[pe];
    }
  }

  // Loon / Stash / Surge：$argument
  try {
    if (typeof $argument !== "undefined" && $argument) {
      if (typeof $argument === "object") merge(env, $argument);
      else merge(env, parseArgString($argument));
    }
  } catch (e3) {}

  // Loon：$environment.params
  try {
    if (
      typeof $environment !== "undefined" &&
      $environment &&
      $environment.params
    ) {
      if (typeof $environment.params === "object")
        merge(env, $environment.params);
      else merge(env, parseArgString($environment.params));
    }
  } catch (e4) {}

  // Quantumult X：URL # 参数（不会发到服务器）
  try {
    if (
      typeof $environment !== "undefined" &&
      $environment &&
      $environment.variables
    ) {
      for (var vk in $environment.variables) {
        if (!Object.prototype.hasOwnProperty.call($environment.variables, vk))
          continue;
        var vv = $environment.variables[vk];
        if (typeof vv === "string") {
          try {
            vv = decodeURIComponent(vv);
          } catch (e5) {}
        }
        env[vk] = vv;
      }
    }
  } catch (e6) {}

  function http(o) {
    return new Promise(function (resolve, reject) {
      if (hasTask) {
        var qxReq = { url: o.url, method: o.method, headers: o.headers };
        if (o.body !== null && o.body !== undefined) qxReq.body = o.body;
        if (o.method === "GET") delete qxReq.body;
        qxReq.opts = {
          redirection: true,
          "skip-cert-verify": false,
          "auto-cookie": false,
        };
        $task.fetch(qxReq).then(
          function (r) {
            resolve({ status: r.statusCode, headers: r.headers, body: r.body });
          },
          function (e) {
            reject(
              new Error("请求失败: " + ((e && (e.error || e.message)) || e))
            );
          }
        );
        return;
      }
      if (hasHttpClient) {
        var req = { url: o.url, method: o.method, headers: o.headers };
        if (o.body !== null && o.body !== undefined) req.body = o.body;
        if (o.timeoutMs) {
          // Loon 的 $httpClient.timeout 单位是毫秒（默认 5000）。
          // Surge / Stash 沿用秒。传成 20 时 Loon 会在 20 毫秒就报 Request timeout。
          req.timeout =
            platform === "Loon"
              ? Math.max(1, Math.round(o.timeoutMs))
              : Math.max(1, Math.round(o.timeoutMs / 1000));
        }
        var isGet = String(o.method || "GET").toUpperCase() === "GET";
        var fnName = isGet ? "get" : "post";
        if (typeof $httpClient[fnName] !== "function") {
          reject(new Error("当前客户端不支持该请求方法"));
          return;
        }
        // 必须用 $httpClient.xxx(...) 成员调用，保留 ObjC 桥接的 self 绑定；
        // 把方法取出来单独调用会在 Shadowrocket 报 "self type check failed for Objective-C instance method"
        $httpClient[fnName](req, function (err, resp, data) {
          if (err) {
            reject(new Error("请求失败: " + err));
            return;
          }
          resolve({
            status: (resp && resp.status) || 0,
            headers: (resp && resp.headers) || {},
            body: data,
          });
        });
        return;
      }
      if (isNode && typeof fetch === "function") {
        var ctrl =
          typeof AbortController === "function" ? new AbortController() : null;
        var timer = null;
        if (ctrl && o.timeoutMs)
          timer = setTimeout(function () {
            ctrl.abort();
          }, o.timeoutMs);
        fetch(o.url, {
          method: o.method || "GET",
          headers: o.headers,
          body:
            o.body === null || o.body === undefined ? undefined : o.body,
          signal: ctrl ? ctrl.signal : undefined,
        })
          .then(function (r) {
            return r.text().then(function (txt) {
              if (timer) clearTimeout(timer);
              resolve({ status: r.status, headers: {}, body: txt });
            });
          })
          .catch(function (e) {
            if (timer) clearTimeout(timer);
            reject(e);
          });
        return;
      }
      reject(new Error("当前运行环境没有可用的 HTTP 客户端"));
    });
  }

  function notify(title, body) {
    try {
      if (typeof $notify === "function") {
        $notify(title, "", body);
        return true;
      }
    } catch (e) {}
    try {
      if (
        typeof $notification !== "undefined" &&
        $notification &&
        typeof $notification.post === "function"
      ) {
        $notification.post(title, "", body);
        return true;
      }
    } catch (e2) {}
    return false;
  }

  function log(msg) {
    try {
      if (typeof console !== "undefined" && console.log) console.log(msg);
    } catch (e) {}
  }

  function finish() {
    try {
      if (typeof $done === "function") $done({});
    } catch (e) {}
  }

  /* ── 持久化存储 + Token 自动抓取 ────────────────────────────────────────
   * rewrite/HTTP 脚本上下文（App 请求经 MITM 时触发）：把请求头里的
   * Authorization 存进客户端持久化存储（键名 zeekr_val，与常见极氪脚本通用），
   * 之后定时任务不填 TOKEN 也能跑。
   * 定时任务上下文：env 里没 Token 就用存储里的兜底。
   * ─────────────────────────────────────────────────────────────────── */
  var ZEEKR_STORE_KEY = "zeekr_val";

  function storeRead() {
    try {
      if (typeof $persistentStore !== "undefined" && $persistentStore && $persistentStore.read)
        return $persistentStore.read(ZEEKR_STORE_KEY);
    } catch (e) {}
    try {
      if (typeof $prefs !== "undefined" && $prefs && $prefs.valueForKey)
        return $prefs.valueForKey(ZEEKR_STORE_KEY);
    } catch (e2) {}
    return null;
  }
  function storeWrite(val) {
    try {
      if (typeof $persistentStore !== "undefined" && $persistentStore && $persistentStore.write) {
        $persistentStore.write(val, ZEEKR_STORE_KEY);
        return true;
      }
    } catch (e) {}
    try {
      if (typeof $prefs !== "undefined" && $prefs && $prefs.setValueForKey) {
        $prefs.setValueForKey(val, ZEEKR_STORE_KEY);
        return true;
      }
    } catch (e2) {}
    return false;
  }
  /** 读一个布尔型参数（大小写不敏感、前缀 ZEEKR_ 可有可无） */
  function envFlag(name, def) {
    for (var k in env) {
      if (!Object.prototype.hasOwnProperty.call(env, k)) continue;
      if (zeekrNormKey(k) !== name) continue;
      var v = String(env[k]).trim().toLowerCase();
      if (v === "" || v === "0" || v === "false" || v === "off" || v === "no") return false;
      // 插件参数没被替换（如 ${CAPDEBUG}）时按默认值处理，别把占位符当成 true
      if (v.charAt(0) === "$" || v.charAt(0) === "<") return def;
      return true;
    }
    return def;
  }

  var scriptType = "";
  try {
    if (typeof $script !== "undefined" && $script && $script.type)
      scriptType = String($script.type);
  } catch (eS) {}
  var inRewrite = /request|response|http/i.test(scriptType)
    ? true
    : !scriptType && typeof $request !== "undefined" && !!$request && !!$request.headers;

  if (inRewrite) {
    // Capture control only: never erase saved credentials or gate scheduled tasks.
    if (!envFlag("CAPTURE", true)) {
      log("[极氪签到] 抓取 Token：关（v3.3.1）；保留已保存凭据与签到定时");
      finish();
      return;
    }
    var rawHeaders = ($request && $request.headers) || {};
    var lower = {};
    for (var hk in rawHeaders) {
      if (!Object.prototype.hasOwnProperty.call(rawHeaders, hk)) continue;
      lower[String(hk).toLowerCase()] = rawHeaders[hk];
    }
    var auth = lower["authorization"] || lower["Authorization"] || "";
    var capDebug = envFlag("CAPDEBUG", false);
    var showTokFlag = envFlag("CAPSHOW", true);
    if (capDebug) {
      var u = String(($request && $request.url) || "");
      notify(
        "🔍 极氪抓取调试（命中一条请求）",
        ($request && $request.method ? $request.method : "?") +
          " " +
          u.replace(/^https?:\/\/[^/]+/, "") +
          "\n" +
          (auth ? "带 Authorization ✓" : "没有 Authorization ✗") +
          "\n（把 CAPDEBUG 关掉就不会再弹）"
      );
    }
    if (auth && /^Bearer\s/i.test(String(auth))) {
      var prev = zeekrTokenFromStore(storeRead());
      var back = prev;
      var capturedDevice = lower["device_id"] == null ? "" : String(lower["device_id"]);
      var oldDevice = zeekrDeviceIdFromStore(storeRead());
      if (prev !== auth || (capturedDevice && capturedDevice !== oldDevice)) {
        storeWrite(
          JSON.stringify({
            authorization: auth,
            device_id: capturedDevice || (prev === auth ? oldDevice : ""),
            ts: Date.now(),
          })
        );
        // 回读一次，确认真的写进去了（有些客户端在 request 脚本里不允许写存储）
        back = zeekrTokenFromStore(storeRead());
      }
      var ti = zeekrParseToken(auth);
      var tip =
        "账号 " +
        (ti.accountId || "未知") +
        "，有效期至 " +
        (ti.exp ? zeekrCSTDate(ti.exp) : "未知") +
        "（剩余 " +
        ti.daysLeft +
        " 天）";
      var stored = back === auth;
      var ruleName = "";
      try {
        if (typeof $script !== "undefined" && $script && $script.name) ruleName = String($script.name);
      } catch (e) {}
      log(
        "[极氪签到] 🔐 已抓取 Token: " +
          tip +
          (stored ? "（已存 ✓）" : "（⚠️ 存储写入失败）") +
          (ruleName ? " 规则:" + ruleName : "")
      );
      var captureNotice = prev !== auth || capDebug;
      // Loon's capture switch must also confirm an already-saved Token.
      // Batch repeated API hits without changing other clients' notification policy.
      var captureNoticeAt = Date.now();
      if (platform === "Loon" && !captureNotice) {
        var previousNoticeAt = 0;
        try {
          previousNoticeAt = Number($persistentStore.read("zeekr_loon_cap_notice_at")) || 0;
        } catch (e) {}
        captureNotice = !previousNoticeAt || captureNoticeAt - previousNoticeAt >= 60000 || captureNoticeAt < previousNoticeAt;
      }
      if (captureNotice) {
        if (platform === "Loon") {
          try {
            $persistentStore.write(String(captureNoticeAt), "zeekr_loon_cap_notice_at");
          } catch (e) {}
        }
        var body =
          tip +
          "\n" +
          (stored ? "已存入客户端持久化存储 ✓，定时任务会自动使用" : "⚠️ 存储写入失败：定时任务无法自动使用，请改用参数手填 TOKEN") +
          (ruleName ? "\n触发规则：" + ruleName : "");
        if (showTokFlag) {
          body +=
            "\n\n青龙等无法自动抓取的平台，把这行复制过去当 Token：\n" + auth;
          // Full credentials stay in configured capture notifications only, never logs.
        }
        notify("✅ 极氪 Token 已自动保存", body);
      }
    } else {
      log("[极氪签到] ⚠️ 这条请求没有 Authorization 头，未抓取");
    }
    finish();
    return;
  }

  // ===== 每日随机时间点闸门 =====
  // 10:00~10:59：按日期哈希选一个目标分钟，到点后第一个 cron 触发才执行；
  // 11:00 之后：若今天还没完成则放行（「兜底补签」——早上忘开 VPN，晚点开了也能补）；10 点前不执行。
  // 当天执行过（zeekr_sched_done_date=今天）之后，全天其余触发直接跳过。
  function zeekrTodayStr() {
    var d = new Date();
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
  }
  function zeekrScheduleGate() {
    try {
      if (typeof $persistentStore === "undefined" || !$persistentStore || typeof $persistentStore.read !== "function") return true;
      var d = new Date();
      var h = d.getHours();
      var today = zeekrTodayStr();
      if ($persistentStore.read("zeekr_sched_done_date") === today) return false;
      if (h < 10) return false; // 早于 10 点窗口：不执行，等正常窗口
      if (h < 11) {
        var hx = zeekrSha1Hex(today + "|zeekr|randsign");
        var hsh = parseInt(hx.slice(0, 8), 16) >>> 0;
        var SLOTS = [0,5,6,10,12,16,19,22,26,28,30,33,37,39,43,46,50,51,56,58]; // 20 个不规律候选分钟
        var targetMin = 10 * 60 + SLOTS[hsh % SLOTS.length];
        var nowMin = h * 60 + d.getMinutes();
        return nowMin >= targetMin;
      }
      // h >= 11：兜底补签——今天还没完成就放行（早上忘开 VPN，晚点开了也能补）
      return true;
    } catch (e) { return true; }
  }
  function zeekrScheduleGateMark() {
    try {
      if (typeof $persistentStore === "undefined" || !$persistentStore || typeof $persistentStore.write !== "function") return;
      $persistentStore.write(zeekrTodayStr(), "zeekr_sched_done_date");
    } catch (e) {}
  }

  // 命中“候选时间点”后再随机 0~59 秒，避免每次都是整分整秒
  function zeekrScheduleDelaySec() {
    try {
      var d = new Date();
      var h = d.getHours();
      if (h < 10 || h >= 11) return 0; // 窗口外（手动测试）不延迟
      return Math.floor(Math.random() * 60);
    } catch (e) { return 0; }
  }

  var tokenSource = zeekrSelectStoredConfig(env, storeRead());
  if (tokenSource === "missing") log("[极氪签到] ⚠️ 缺少 Token：请显式配置 TOKEN/ZEEKR_TOKEN，或打开极氪 App 抓取");

  var RT = {
    platform: platform,
    tokenHint:
      "❌ 缺少 Token：请在客户端参数的 TOKEN/ZEEKR_TOKEN 里填 Bearer Token（或先打开极氪 App 抓一次）",
    tokenSource: tokenSource,
    env: env,
    http: http,
    notify: notify,
    log: log,
    finish: finish,
  };

  if (!zeekrScheduleGate()) {
    log("[极氪签到] 未到今日随机时间点或今日已完成，本次跳过");
    RT.finish();
    return;
  }
  zeekrScheduleGateMark();

  // 命中候选时间点后，再随机延迟 0~59 秒（避免每次都是整分整秒）
  var zeekrDelaySec = zeekrScheduleDelaySec();
  if (zeekrDelaySec > 0) log("[极氪签到] 命中后随机延迟 " + zeekrDelaySec + " 秒执行");
  zeekrSleep(zeekrDelaySec * 1000)
    .then(function () { return zeekrMain(RT); })
    .then(function (r) {
      RT.finish();
      if (isNode && r && r.ok === false) process.exit(1);
    })
    .catch(function (err) {
      var msg = "❌ 执行异常: " + ((err && err.message) || String(err));
      log("[极氪签到] " + msg);
      notify("❌ 极氪签到异常", msg);
      RT.finish();
      if (isNode) process.exit(1);
    });
})();
