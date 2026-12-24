# 技术规格

> 本文档描述数据模型、目录结构、模块划分与关键流程。原则性约束见 `CHARTER.md`，阶段范围见 `roadmap.md`。

## 一、技术栈

| 层 | 选型 | 理由 | 备选 |
|---|---|---|---|
| 桌面壳 | Electron | 渲染行为稳定，生态成熟 | Tauri（体积更小，生态较弱） |
| 构建 | Vite + TypeScript | 启动快，与 Electron 集成成熟 | — |
| 包管理 | pnpm workspace | 多包复用，Web 端需要共享 core | npm workspaces |
| UI | React 18 | React Flow 依赖 React 生态 | — |
| 画布 | React Flow | 拖拽、连线、框选开箱可用，节点是 DOM 便于内嵌表单 | AntV X6、自研 Canvas |
| 布局 | elkjs | 分层 / 正交 / 径向齐全，支持嵌套分组，可跑在 Worker | dagre（无正交路由） |
| 状态与撤销 | immer (`produceWithPatches`) | patch 天然适合撤销栈与命令合并 | 手写命令逆操作 |
| 文本解析 | SQL：node-sql-parser（备选 sql-parser-cst）；Mermaid：官方 parser；PlantUML：自研受限子集 | SQL 多方言覆盖，Mermaid 官方维护，PlantUML 无可靠 JS 解析器 | PlantUML 走 Java 服务（Electron 下不可接受） |
| 文件监听 | chokidar | 跨平台稳定 | fsevents |
| 校验 | zod | 运行时校验 + TS 类型推导 | ajv + JSON Schema |
| 测试 | Vitest（单测）、Playwright（e2e） | 与 Vite 同栈 | — |

## 二、架构分层

```
┌─────────────────────────────────────────────┐
│ apps/desktop    Electron 主进程 + 渲染进程入口 │
├─────────────────────────────────────────────┤
│ packages/ui     项目视图、编辑器视图、对话框    │
├─────────────────────────────────────────────┤
│ packages/renderer  画布、主题系统、图片导出     │
│ packages/kinds     三个内核的类型注册与校验     │
├─────────────────────────────────────────────┤
│ packages/core     文档模型、命令、撤销、迁移    │
│ packages/layout   elk 封装与增量布局           │
│ packages/convert  文本与图互转（sql / mermaid │
│                   / plantuml）                │
└─────────────────────────────────────────────┘
```

依赖方向严格自上而下。`core`、`kinds`、`layout`、`convert` 不得引用 Electron 或 React，保证 Web 端可直接复用。

## 三、数据模型

### 3.1 文档

```ts
interface DiagramDoc {
  schemaVersion: 1;
  id: string;              // uuid，文档级标识，重命名不变
  title: string;           // 与文件名同步
  kind: 'generic' | 'datamodel' | 'tree';
  preset: 'flowchart' | 'architecture' | 'deploy' | 'er' | 'database' | 'mindmap';
  templateId: string;        // 外观模板 id，只存 id 不存颜色
  contentTemplateId?: string; // 内容模板 id，仅作来源溯源，无运行时依赖
  createdAt: string;
  updatedAt: string;
  structure: Structure;
  layout: Layout;
  viewport: Viewport;
  meta?: Record<string, unknown>;  // 方言、视图模式等
}
```

`kind` 是内核，`preset` 是用户可见的类型。同一个 `kind` 可以有多个 `preset`，预设只影响图形库与布局策略。

### 3.2 结构层

```ts
interface Structure {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  groups: Group[];
}

interface DiagramNode {
  id: string;                        // 通用图用 uuid；数据模型图用自然键
  type: string;                      // 由内核注册表解释，如 'rect' | 'entity'
  text: string;
  size?: { w: number; h: number };
  data?: Record<string, unknown>;    // 类型专属数据
}

interface DiagramEdge {
  id: string;
  from: { node: string; port?: string };
  to: { node: string; port?: string };
  label?: string;
  kind?: string;                     // 'flow' | 'fk' | 'relation'
  router?: 'orthogonal' | 'bezier' | 'straight';
  waypoints?: { x: number; y: number }[];  // 手动折点，为空时自动路由
}

interface Group {
  id: string;
  text: string;
  members: string[];                 // 节点 id
}
```

### 3.3 布局与视图

```ts
interface Layout {
  positions: Record<string, { x: number; y: number }>;
  pinned: string[];                  // 用户手动拖过的节点，自动布局不覆盖
  algorithm?: 'layered' | 'orthogonal' | 'radial' | 'manual';
}

interface Viewport { x: number; y: number; zoom: number; }
```

### 3.4 数据模型图专属

```ts
interface EntityData {
  schema?: string;                   // PG 的 schema，MySQL 的 database
  table: string;
  dialect: 'mysql' | 'postgresql';
  columns: Column[];
  raw?: RawFragments;
}

interface Column {
  name: string;
  type: string;                      // 原生类型字符串，不做跨方言抽象
  category: 'int' | 'decimal' | 'string' | 'text' | 'time'
          | 'bool' | 'json' | 'binary' | 'enum' | 'other';
  nullable?: boolean;
  pk?: boolean;
  fk?: { table: string; column: string; onDelete?: string; onUpdate?: string };
  autoIncrement?: boolean;
  defaultValue?: string;
  comment?: string;
}

interface RawFragments {             // 透传通道，图上不渲染
  tableOptions?: string[];           // ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  indexes?: string[];
  checks?: string[];
  comments?: string[];               // PG 的 COMMENT ON ...
  unrecognized?: string[];           // 解析失败的原始语句
}
```

**节点 id 规则**：数据模型图的表节点 id 为 `{schema}.{table}`，字段为其下级标识 `{schema}.{table}.{column}`。确定性 id 保证重复导入能对齐同一节点，保留位置与人工修改。通用图与树形图使用 uuid。

> **M2 调整（2026-12-24）**：外键明细改存连线 `fkRefs`，`Column.fk` 不再写入文档；`Column.category` 不入库，渲染时由类型字符串推导；关系基数由连线 `cardinality` 承载。字段级标识只用于界面提示，不落盘。以 `docs/2026-12-24-datamodel-and-sql/spec.md` 第七节为准。

### 3.5 模板体系

模板分两个维度，互不引用。

```ts
// 外观模板：影响渲染，文档只存 id
interface AppearanceTemplate {
  id: string;                        // default | blueprint | ink | ...
  name: string;
  tokens: Record<string, string>;    // CSS 变量名 → 值，明暗两套
}

// 内容模板：起步结构，在编辑器「从模板引入」时深拷贝一次
interface ContentTemplate {
  id: string;
  name: string;
  kind: 'generic' | 'datamodel' | 'tree';
  preset: Preset;
  structure: Structure;              // 深拷贝并合并进当前文档
}
```

- 外观模板跨图类型复用，渲染层映射为 CSS 变量；换模板只改 `templateId`
- 内容模板在编辑器内引入时深拷贝进当前文档，`contentTemplateId` 仅作溯源
- 修改任一模板文件，都不得影响已存在的文档

## 四、目录结构

### 4.1 用户项目（磁盘上的数据）

```
我的项目/
├─ .drawit/
│  ├─ index.json          # 索引缓存：路径、标题、kind、preset、模板、更新时间
│  └─ thumbs/
│     └─ {docId}.png
├─ 需求分析/
│  └─ 订单审批.draw.json
└─ 数据模型/
   └─ 电商库-ER.draw.json
```

- 文件名使用用户可见标题，冲突时追加序号
- `.drawit/` 可安全删除，重启后重新扫描重建
- 索引损坏不阻塞打开，降级为全量扫描

### 4.2 代码仓库

```
draw-it/
├─ CHARTER.md
├─ mission.md
├─ roadmap.md
├─ tech-spec.md
├─ mockup/
│  ├─ style-preview.html      # 编辑器视图风格稿
│  └─ project-view.html       # 项目视图与新建对话框风格稿
├─ pnpm-workspace.yaml
├─ packages/
│  ├─ core/                   # 文档模型、命令、撤销、迁移、校验
│  ├─ kinds/                  # generic / datamodel / tree 三个内核
│  ├─ layout/                 # elk 封装、增量布局、Worker 入口
│  ├─ convert/                # 文本与图互转
│  │  ├─ core/                # 统一接口：toModel / fromModel / 透传
│  │  ├─ sql/                 # DDL 解析、生成、diff
│  │  ├─ mermaid/             # Mermaid 适配
│  │  └─ plantuml/            # PlantUML 受限解析
│  ├─ renderer/               # React Flow 封装、主题、导出
│  └─ ui/                     # 项目视图、编辑器视图、通用组件
├─ apps/
│  ├─ desktop/                # Electron 主进程 + preload + 渲染入口
│  └─ web/                    # Web 端（M6）
└─ tests/
   └─ fixtures/               # 真实 schema、文本样例、文档样例
```

## 五、模块划分

| 模块 | 职责 | 关键接口 |
|---|---|---|
| `core/model` | 文档类型定义、默认值、工厂方法 | `createDoc(kind, preset, templateId)` |
| `core/commands` | 所有编辑操作的唯一入口 | `dispatch(cmd)`、`undo()`、`redo()` |
| `core/schema` | zod 校验、版本迁移 | `parseDoc(json)`、`migrate(doc)` |
| `core/registry` | 内核注册表 | `registerKind(def)`、`getKind(id)` |
| `kinds/generic` | 五种形状、锚点、正交路由、对齐 | `shapes`、`defaultEdges`、`layoutHint` |
| `kinds/datamodel` | 实体卡片、字段编辑、键约束、双视图 | `EntityNode`、`toLogical(doc)`、`toPhysical(doc)` |
| `kinds/tree` | 中心主题、键盘建节点、折叠 | `TreeCanvas`、`insertChild()` |
| `layout` | elk 封装、pinned 处理、增量布局 | `layout(doc, opts): Promise<positions>` |
| `convert/core` | 统一转换接口、格式识别、合并策略 | `toModel(text, fmt, opts)`、`fromModel(doc, fmt, opts)` |
| `convert/sql/parser` | 方言适配、AST 归一 | `parse(sql, dialect): EntityData[]` |
| `convert/sql/generator` | 拓扑排序、模板拼接、透传回填 | `generate(doc, options): string` |
| `convert/mermaid` | flowchart / erDiagram 导入，flowchart 导出 | `MermaidConverter` |
| `convert/plantuml` | activity / component / class 受限解析与导出 | `PlantUmlConverter` |
| `renderer/theme` | 模板表、CSS 变量注入 | `applyTemplate(id)` |
| `renderer/export` | PNG 导出、视口适配 | `exportPng(doc, opts)` |
| `ui/project` | 项目树、卡片网格、新建对话框 | — |
| `ui/editor` | 三栏布局、属性面板、工具栏 | — |
| `apps/desktop` | 目录扫描、原子写、文件监听、IPC | `project.open()`、`file.save()` |

## 六、关键流程

### 6.1 打开项目

1. 主进程读取目标目录，若存在 `.drawit/index.json` 则加载
2. 用目录实际内容比对索引，差异项做增量修正
3. 启动 chokidar 监听，忽略 `.drawit/` 自身写入
4. 索引缺失或损坏时全量扫描，重建后异步写回

### 6.2 新建文件

1. 用户只选择类型（`preset`）并输入标题；类型默认取上次使用值，缩略图末尾的新建卡片默认流程图
2. `createDoc()` 生成空白文档（外观模板固定 `default`，进入编辑器后可随时切换）
3. 内容模板不在新建流程中出现，改为编辑器内「从模板引入」
4. 写入磁盘，失败则提示且不进入编辑器
5. 更新索引，写入占位缩略图，延后渲染真实缩略图

### 6.3 编辑与撤销

1. 所有交互最终生成一个命令，经 `dispatch()` 应用到文档
2. 使用 `produceWithPatches` 得到 `[nextDoc, patches, inversePatches]`
3. `patches` 入 undo 栈，`inversePatches` 入 redo 栈
4. 拖拽过程中只更新渲染层临时状态，`mouseup` 时提交一次命令
5. 文本输入按 500ms 停顿合并为一次命令

### 6.4 保存

1. 序列化文档，写入同目录临时文件
2. `fsync` 后 `rename` 覆盖目标文件，保证原子性
3. 更新 `updatedAt` 与索引
4. 每 30 秒或有变更时自动保存，窗口关闭前强制落盘

### 6.5 文本导入（SQL / Mermaid / PlantUML）

1. 用户粘贴或选择文件，按扩展名与内容特征识别格式，允许手动覆盖
2. 对应转换器解析为中间结构，未识别片段进入透传段
3. `convert/core` 按自然键与现有文档比对，产出新增、消失、变更三类
4. 界面展示 diff 预览，用户确认后应用
5. 新增节点交给 `layout` 做局部布局，仅排布新节点，不重排 pinned 节点
6. 「消失」项标记为待确认，删除需二次确认
7. 文本中自带的位置信息一律丢弃，坐标由本地布局重新生成

### 6.6 文本导出（SQL / Mermaid / PlantUML）

1. 按目标格式取得对应转换器，所有格式共用同一套导出前校验
2. SQL：按外键依赖做拓扑排序，被引用表先建；循环外键拆为 `ALTER TABLE` 追加
3. Mermaid / PlantUML：按分组边界输出子图，节点标识使用稳定 id
4. 回填透传段内容，保持与导入时一致
5. 生成前检查目标格式不支持的特性，输出提示清单
6. 展示结果预览，支持复制与保存为文件

### 6.7 自动布局

1. 由用户手动触发，不在编辑时实时运行
2. 输入为 `structure` 与现有 `pinned` 列表，在 Worker 中调用 elk
3. 输出仅覆盖非 pinned 节点的坐标
4. 完成后一次性提交布局命令，可整体撤销

### 6.8 切换与引入模板

1. 外观模板与配色方案统一在编辑器顶栏「主题」弹层中切换
2. 修改 `doc.templateId` / `colorSchemeId`，只影响渲染层样式变量
3. 文档的 `structure` 与 `layout` 不发生任何变化
4. 内容模板从编辑器「从模板引入」，深拷贝节点/连线/分组并偏移到现有内容右侧，可一次撤销回退；`contentTemplateId` 仅作溯源

## 七、性能实现约束

| 约束 | 实现手段 |
|---|---|
| 拖拽 60fps | 拖动期只改 `transform`，不写文档；松手提交一次 |
| 边不产生渲染开销 | 全部边由单层 SVG 绘制，不为每条边挂载组件 |
| 大图首屏 | 开启可视区内元素渲染，节点组件 memo，按 id 稳定引用 |
| 布局不阻塞 | elk 运行在 Worker，主线程只接收坐标；执行期间显示进度且允许操作 |
| 文档打开快 | 索引记录摘要，列表页不解析全量文档；打开时才读取完整 JSON |
| 撤销栈可控 | 仅存 patch，不存整份文档快照；限制栈深度并做内存告警 |

## 八、安全与边界

- Electron：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`
- preload 只暴露白名单 API，不暴露 `require` 与任意 `ipcRenderer`
- 所有文件路径经主进程校验，必须位于当前项目根目录内，拒绝 `..` 穿越与符号链接逃逸
- 读取外部文档先校验 `schemaVersion`，未知版本拒绝加载并提示，不做猜测性解析
- 渲染进程设置 CSP，不加载远程脚本
- 所有文本格式解析只在本地执行，不上传用户 schema 与图内容；解析器不执行输入中的任何代码

## 九、测试策略

| 层 | 内容 |
|---|---|
| 单元测试 | `core` 的命令与撤销、迁移、zod 校验；`layout` 的 pinned 行为 |
| fixture 测试 | `convert` 各格式用真实样例做「解析 → 生成 → 再解析」等价断言；Mermaid 锁定版本并做快照 |
| 回归样例 | 保存一批典型文档 JSON，验证渲染与导出不退化 |
| e2e | Playwright 驱动 Electron：新建项目、建文件、画图、保存、重开 |
| 性能用例 | 200 节点文档的打开、拖拽、布局耗时纳入 CI 阈值 |

严格禁止的测试写法：为了让断言通过而放宽 schema 校验、跳过迁移分支。

## 十、原型参考

两份风格稿是实现的视觉基线，可直接对照：

- `mockup/project-view.html` — 项目视图：左侧项目树、文件卡片网格（缩略图优先识别）、四步新建对话框（类型 / 起步结构 / 外观模板 / 文件名），支持明暗切换
- `mockup/style-preview.html` — 编辑器视图：三栏布局、流程节点与 ER 卡片、选中锚点、三套模板切换与明暗切换

原型中的配色与间距即最终 `renderer/theme` 的取值来源，实现时以 CSS 变量形式落地，不硬编码。

## 十一、跨平台差异

桌面端同时支持 Windows 与 macOS。Electron 抹平了运行时差异，但下列十项必须在代码里显式处理，否则会在另一平台上暴露。

| 差异 | Windows | macOS | 处理方式 |
|---|---|---|---|
| 修饰键 | `Ctrl` | `Cmd` | 统一抽象为 `Mod` 键，快捷键定义只写 `Mod`，运行时按平台映射 |
| 字体 | Microsoft YaHei | PingFang SC | 统一字体栈，平台首选 + `system-ui` 回落 |
| 文件监听 | 网络盘与大目录可能漏事件 | fsevents 稳定 | chokidar 开启 polling 回退，按目录类型自动切换 |
| 路径分隔符 | `\` 与盘符 | `/` | 内部一律用 posix 风格，出入磁盘时转换 |
| 路径长度 | 260 字符限制 | 无硬限制 | 相对路径 + 超长时给出明确提示，不静默失败 |
| 大小写 | 不敏感 | 默认不敏感 | 索引匹配统一小写归一化 |
| 非法字符 | `\ / : * ? " < > |` | `:` | 保存前统一过滤，命中时提示用户 |
| 应用菜单 | 窗口内菜单栏 | 全局应用菜单 | Windows 隐藏默认菜单，自绘顶栏；mac 保留系统菜单以支持标准快捷键 |
| 高 DPI | 125% / 150% 缩放 | Retina | 所有尺寸用逻辑像素；导出按 `devicePixelRatio` 计算 |
| 打包 | nsis | dmg | electron-builder 双目标，签名与公证留到发布阶段 |

验收要求：同一份文档两端打开渲染一致，往返保存字节一致（时间戳除外）。每个里程碑结束前在 Windows 真机上执行 `2026-12-24-project-and-canvas/validation.md` 第七节用例，不使用虚拟机模拟代替。

## 十二、待定项

以下问题尚未拍板，实现前需确认：

1. 思维导图的能力深度（是否需要图片、备注、附件、分支配色规则）
2. AI 的交互形态（侧边对话 / 选中改写 / 全图生成）
3. Web 端读写本地文件的方式（浏览器文件访问 API 与云端二选一）
4. 导出格式范围（是否包含 PDF）
5. 自动更新与代码签名方案

已定案：绘图引擎 React Flow；内容模板纳入当前范围；Mermaid / PlantUML 互转排入 M3。决策记录见 `roadmap.md`。
