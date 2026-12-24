# DSH Orchestrator

在 DeepSeek Harness（DSH）的原对话里管理多智能体工程任务。目标是让开发、复核和返修都有明确的责任人，并能证明每次交付对应哪份代码。

**当前是开发预览，不是可以安装后自动派单的插件。** 已有可运行的离线契约检查和只读展示适配器。执行通道仍在验证，真实派单、自动返修和生产接入尚未开放。

## 离线编排预览

使用 Node.js 24.22.3 或兼容的 Node.js 24 版本，在项目根目录运行。以下测试直接加载 TypeScript 源文件，不需要安装依赖或配置模型：

```sh
node --test tests/preview/eligibility.test.mjs
```

[核心入口](./core/preview/index.ts)与[资格判定](./core/preview/eligibility.ts)使用合成输入，检查候选资格、绑定关系和阻断条件。预览结果不授予执行权限，也不会向真实客户端派单。

[工具链检查](./scripts/check.sh)和上面的核心回归是两条不同的检查路径。工具链需要锁定的本地开发依赖；单独运行工具链不代表预览测试已执行。仓库附带的提交钩子仅适用于受控的工具链验证环境，默认不启用。

## 一个任务怎么走

例如，开发者提交第一版，复核者发现问题 Q1。系统应把 Q1 退回原作者的原会话，拿到第二版后重新复核。若原会话失效，任务就暂停并说明原因，不会把返修交给另一个同名角色。

这是目标流程。现在可以检查的是展示数据是否符合契约，不能用演示画面证明任务已执行。见[架构与验证顺序](./ARCHITECTURE.md)。

## 快速验证：不需要模型、密钥或网络

使用 Node.js 24，在仓库根目录运行：

```sh
node 'docs/product/07-PixOffice-只读数据契约/05-check.cjs'
node 'docs/product/09-PixOffice-契约修订与主线最小补充/04-check.cjs'
```

第一条检查历史契约，第二条在旧用例之上检查修订版。两组有重叠，不能把数量相加。正常结果是命令退出码为 0，失败数为 0。

## 本地查看只读前端

[展示适配器](./frontend/dsh-office/)只接收脱敏后的快照。前端测试和场景构建与上面的纯 Node.js 检查是两条不同路径。

`frontend/pixoffice` 是 Git 子模块，固定到 [Pix Office `94ce6060`](https://github.com/workbzw/pixoffice/tree/94ce6060ff640e9198f95518699c5f2ce3fcdb0b)。初始化时由 Git 从原仓库取回该版本；本仓不复制上游文件。上游[软件许可证](https://github.com/workbzw/pixoffice/blob/94ce6060ff640e9198f95518699c5f2ce3fcdb0b/LICENSE)与[素材许可说明](https://github.com/workbzw/pixoffice/blob/94ce6060ff640e9198f95518699c5f2ce3fcdb0b/licenses/README.md)分别适用，图片的使用与再分发须另行确认。不初始化子模块也能运行上面的离线检查。

使用 Node.js 24 和 npm。首次检出后先初始化固定版本，再安装依赖并生成本地资源。请先审阅上游脚本，不要用 `--remote` 跟随最新版。

```sh
git submodule update --init --checkout --depth 1 -- frontend/pixoffice
npm --prefix frontend/pixoffice ci
npm --prefix frontend run prepare:pixoffice
npm --prefix frontend run verify:upstream
npm --prefix frontend run lint
npm --prefix frontend run typecheck
npm --prefix frontend test
npm --prefix frontend run build:cases
npm --prefix frontend run preview:cases
```

打开终端显示的本机回环地址。页面使用合成数据，切换场景或模拟断线不会启动客户端，也不会写入业务状态。按 Ctrl+C 停止预览。

## 仓库导航

- [架构方案](./ARCHITECTURE.md)：谁能决定派单、谁负责送达、如何判断失败。
- [术语](./GLOSSARY.md)：责任实例、原会话和返修尝试。
- [历史契约](<./docs/product/07-PixOffice-只读数据契约/>) 与 [修订契约](<./docs/product/09-PixOffice-契约修订与主线最小补充/>)：结构、合成样本和校验器。
- [前端脚本](./frontend/package.json) 与 [投影测试](./frontend/dsh-office/projection.test.mjs)：可执行的前端验证入口。

## 贡献与许可

请用最小的合成样本复现问题，附上运行命令和实际结果。不要提交真实会话号、日志、凭据、工作区缓存或未经许可的素材。

公开快照中的自有代码与文档按该快照随附的许可证使用。第三方项目、依赖和美术素材各自适用原许可；软件许可不代表取得图片再分发权。
