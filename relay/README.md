# 桌面串门中继

这个可选的 Cloudflare Worker 为两个桌面端转发二进制 WebSocket 消息。局域网直连和本机模式无需中继。应用没有预设的公共服务器。

## 部署

需要可创建 Workers 和 Durable Objects 的 Cloudflare 账户。先检查账户的[用量及计费设置](https://developers.cloudflare.com/durable-objects/platform/pricing/)。以下命令从仓库根目录开始，使用 Node 24 和固定版本的 Wrangler，无需把部署工具加入桌面依赖。

```sh
cd relay
npx wrangler@4.177.0 deploy --dry-run
npx wrangler@4.177.0 login
npx wrangler@4.177.0 deploy
```

第一条 Wrangler 命令只在本地打包。后两条用于登录和实际发布。如果同一账户已使用这个 Worker 名称，请先调整 [wrangler.toml](wrangler.toml) 的 `name`。保留 `ROOMS` 绑定、`VisitRoom` 类名和首次迁移。已有部署升级时遵循 [Durable Objects 迁移说明](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/)。

将部署输出的 HTTPS 地址改为 WSS，保留主机名。两端**都要选同一个中继**。在开发环境的仓库根目录 `.env` 中配置，或在启动应用的进程环境中传入，例如

```dotenv
LOBUDDY_VISIT_RELAY=wss://lobuddy-visit.example.workers.dev
```

请用实际分配的域名替换示例。打包版只读取进程环境，修改后完整退出并重新启动。桌面端接受有有效证书的公网域名和标准 443 端口，拒绝路径、凭据、查询参数、重定向及含内网地址的 DNS 响应。邀请码不能改变连接地址。

## 邀请

1. 房主在「桌面联机 → 建房」选择「异地中继」，填写昵称后点「邀请朋友」。
2. 点「复制邀请码」，通过可信的私密渠道把整段邀请发给朋友。六位房间码用于路由，后面的随机口令用于认证。单独的数字不能入房。不要把完整邀请放进网址、日志、工单或公开聊天。
3. 朋友在「加入」中选择「异地中继」，粘贴完整邀请并填写昵称。五分钟内可用一次。再次邀请会生成新的房间码与口令。房主最多接入三位朋友。
4. 若连接中断，使用新邀请。房主退出会关闭所有连接。在系统锁屏、休眠或到达自选时限时，客户端自动断开。

## 运行边界

- [worker.mjs](worker.mjs) 只接收桌面端 WebSocket 升级。路径为 `/visit/<六位码>/host` 或 `/visit/<六位码>/guest`。禁止浏览器 Origin 和查询参数。每份邀请对应一对套接字，多人由房主客户端分别连接和转发。
- [room.mjs](room.mjs) 不解析消息内容。单条消息限 19–770 字节，每端每秒最多 12 条。等待窗口为 5 分钟，转发时检查两小时上限。桌面端独立负责关闭空闲失联、到期和撤销的连接。
- 参考 [WebSocket Hibernation 示例](https://developers.cloudflare.com/durable-objects/examples/websocket-hibernation-server/)和 [Workers Chat 示例](https://github.com/cloudflare/workers-chat-demo)。配对标志、时限和计数附在活动套接字上，跨休眠可恢复。脚本不调用存储 API，不写消息日志，不建立持久房间或成员表。迁移项指定 Durable Object 类型。
- 桌面端复用 [一次性认证和加密帧](../desktop/electron/courtyard-link.ts)。中继只能转发随机握手证明和加密记录，拿不到口令或解密密钥。网络服务仍能观察连接地址、角色、房间码、时间和流量大小。多人房主是各条加密链路的端点，会处理转发给其他座位的互动。只加入信任的房间。
- 房间码可能碰撞，探测者也可能占用等待中的连接，造成认证失败。公开部署前按使用范围设置访问和速率限制，避免记录完整请求路径。无需为客户端开放其他入站端口。

## 验证

在仓库根目录执行 `npm run check` 和 `npm run test:visit`。双实例脚本通过本机 WebSocket 复用同一份路由、配对和转发规则，不访问已发布的 Worker。部署后可用两个独立桌面端做一次实际邀请，检查双方都能看到对方的动作，离开后不能复用旧邀请。直接在浏览器打开域名会返回 404。
