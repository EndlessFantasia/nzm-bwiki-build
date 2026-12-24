# NZM Wiki → BWIKI 本地编译器

源代码唯一维护入口仍为 `nzm-wiki`。本仓库独立于主站 checkout，默认从干净的已提交版本 `42a1ab9cb6a5686612cee780e5373ae26bafb1b6` 导出明确白名单内的源码和公开资源，不读取现有 BWIKI 原型、工作区改动、refs、`.env` 或账号凭据。

## 使用

```powershell
cd nzm-bwiki-build
pnpm build
pnpm preview
```

- **站点预览**：`http://127.0.0.1:4327/site`，原生宿主导航及页面主体。
- **bwiki-cli 调试入口**：`http://127.0.0.1:4327/`，查看生成原生词条。
- `pnpm test`：计算器安全表达式适配测试。
- `pnpm test:preview`：实际 Chrome 本地预览交互检查。
- `node scripts/build.mjs --revision <已提交的清洁Git SHA>`：从新主站版本重新编译。
- `node scripts/build.mjs --route /weapons --out .cache/weapons-test`：局部验证，不覆盖完整站点。
- `node scripts/build.mjs --from-release dist --out .cache/adapter-test`：仅适配层变化，在同一提交的已验证树基础上重新分包；数据/业务源码变更必须完整构建。

新完整构建会在独立目录完成后再切换 `dist`，上一版保存在本地 `.cache/release-history`。切换版本后重新运行 `pnpm preview`（使用新清单），避免在同一会话混用版本。预览运行服务仅监听本机，不会使用真实 BWIKI API 或账户。

## 设计

1. `prepare-source.mjs` 按 Git 提交导出文件并独立使用 pnpm 锁文件安装依赖。主站原工作树不修改。
2. `build.mjs` 调用主站生产 `getPageExtensions` 与 `generateStaticParams`，遍历 Next.js 实际页面。服务端 React 组件在构建期运行，保留所有客户端组件引用及 props 为结构化树；不抓取 HTML、不嵌套 Next 页面。
3. 浏览器编译共享实际 React 客户端源码、Next Link/Image/Navigation 适配器和作用域样式，按引用动态加载模块。原始页面容器、BossDifficultyProvider、搜索、命令面板及计算器保留，不复制 Next SiteShell。
4. 顶部品牌、导航和搜索由 BWIKI 宿主渲染，导航清单来自原 `lib/site-navigation.ts`。主站内容的整屏裁切针对 Wiki 宿主调整为完整可滚动展示。使用主站公开数据生成器生成搜索索引及武器数值。
5. `dist/release.json`、`dist/data/`、`dist/assets/`、`dist/public/` 组成完整本地发布产物；`dist/bwiki-workspace/` 是独立 CLI 词条候选，`dist/publish-plan.json` 是明确禁止上线的 dry-run 校验计划。

## 验证结果与边界

该基线 48 个生产入口、1763 个具体路由全部编译，零服务器树渲染失败。已用 Chromium 实测首页所有卡片和社区信息、原生分组导航、移动端菜单、武器筛选及详情、插件、灯塔、首领难度切换、2673 条原始搜索索引、65 件武器数据的原伤害计算器和通用表达式计算。桌面专属设置页面不作为 BWIKI Web 内容发布。需要实际网关或账户的战绩/工作室后端操作未验证。

与同版本公网原站在 1440×900 的实测对照：左栏 184px、顶栏 56px，正文、标题、筛选网格及武器详情固定目录位置对齐。武器图鉴和精绝兽神详情（滚动 0/400px）的业务截图区域 RGB 像素完全相同；首页固定同一随机背景及动画时间后为 99.799%。顶部原生宿主的实底防止内容透出，原生维护入口也不会被隐藏，因此不宣称生产 BWIKI 整站像素 100% 一致。Geist/Geist Mono 字体使用主站部署的公开文件，来源及 OFL 许可记录于 `runtime/fonts/geist/`。

**目前不是可上线包**：目标 BWIKI 的 JS 模块/原生 URL 转译、内容模型、单页体积/频率上限、图片著作权及上传映射等尚未通过授权沙盒。生成的 `MediaWiki:Sidebar`、Widget 和版本化页面仅为生产映射候选，严禁直接用 CLI `push --apply` 全部推送。部署前应核对线上修订号、权限、逐文件哈希，并以最后更新版本指针完成激活/回退。本项目构建和 CI 不获取 BWIKI 凭据、不写线上、不执行 Git push。

指定上游路径与版本：

node scripts/build.mjs --repository ../nzm-wiki --revision <主站完整提交 SHA>

## GitHub Actions

公共构建器提供 reusable workflow，主站按完整构建器 commit SHA 调用；上游源码也锁完整 SHA。集成模板和说明见 [docs/ci.md](docs/ci.md)。只上传编译、校验及 dry-run 产物，不执行 BWIKI 发布。

