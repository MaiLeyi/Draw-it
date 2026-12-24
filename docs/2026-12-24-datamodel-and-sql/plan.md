# 数据模型图与 SQL 双向 · 实现计划（M2）

> 配套 `spec.md` 与 `validation.md`。计划按能力依赖排序，不按时间排。每个工作包完成后即可独立验收，不通过不进入下一包。

## 一、总体策略

先证伪最大的不确定项，再动手建模块。

M2 的成败几乎全部压在「DDL 能不能解析干净」这一点上：解析覆盖率不够，实体卡片、视图、导出做得再细也没有意义。因此第一个工作包不是写代码，而是拿真实 schema 跑覆盖率探针，把 `node-sql-parser` 的能力边界量出来，再决定是否需要补丁层或换库（`sql-parser-cst` 为备选）。

探针通过后，纵向打通一条最薄链路：**粘贴一段建表 SQL → 解析成实体卡片 → 导出回等价 SQL**。这条链路跑通后再补内联编辑、视图切换、diff 合并与循环外键。

理由：`convert`、`core`、`renderer`、`ui` 四层的契约（自然键、`fkRefs`、透传片段）最容易在纸面上写错，跑通一次才能暴露。

## 二、工作包

### W0 · DDL 解析覆盖率探针

**目标**：用真实数据决定解析方案，避免写到一半发现覆盖不足。

交付：
- 采集 3 份真实 schema（不少于 30 张表）：一份 MySQL 生产库、一份 PostgreSQL 生产库、一份含循环外键与复合外键的样例
- 探针脚本：`node scripts/sql-probe.mjs <file> --dialect mysql|postgresql`，输出语句总数、成功解析数、失败语句原文与行列
- 覆盖率报告：失败类型归类（如 `COMMENT ON`、`SERIAL`、`CREATE INDEX USING`、`CHECK`、`PARTITION BY`）
- 方案结论：`node-sql-parser` 直用 / 直用 + 预处理补丁 / 换 `sql-parser-cst`

完成判据：两份生产 schema 的语句级解析成功率 ≥ 98%，未解析语句全部可归类且有明确的保留策略。

依赖：无。

风险：探针结论否定既定技术选型。对策：W0 只产出结论与适配层接口，不写业务代码；换库时代价被限制在 `convert/sql/parse.ts` 一个文件内。

---

### W1 · `packages/convert` 骨架与 SQL 解析

**目标**：把 SQL 文本变成与图无关的中间模型。

交付：
- 新包 `packages/convert`，依赖 `@drawit/core`，禁止依赖 Electron / React
- `convert/types.ts`：`EntityModel`、`RelationModel`、`PassThrough`、`ConvertHint`、`MergeDiff`
- `convert/index.ts`：格式注册表 `converters: Record<Format, Converter>`，暴露 `toModel` / `fromModel`
- `convert/sql/parse.ts`：`node-sql-parser` 封装、方言选择、错误定位
- `convert/sql/normalize.ts`：AST → `EntityModel[]`（表名、schema、列、约束、外键、透传片段）
- `convert/sql/dialect.ts`：标识符引用、类型字符串原样保留、方言特征识别（8.2 的自动判断）、按方言归一化表名（MySQL 大小写不敏感，PG 敏感）
- `USE` / `\connect` 的 schema 作用域跟踪；`CREATE DATABASE` / `CREATE SCHEMA` 转透传
- 未识别语句收集与 `unrecognized` 归类；解析失败分级（阻断级 / 部分失败）

完成判据：探针中的三份 fixture 全部归一化成功；单元测试断言表数、字段数、外键数与手工核对值一致。

依赖：W0。

---

### W2 · 文档模型扩展

**目标**：让文档能安全地装下数据模型，且自然键稳定。

交付：
- `core/src/model.ts`：新增 `entity` 形状、`EntityData`、`Column`、`RawFragments`、`FkRef`，`DiagramEdge` 增加 `fkRefs` / `cardinality`，`Kind` / `Preset` 沿用既有枚举
- `core/src/schema.ts`：zod 校验收紧（`entity` 节点必须带合法 `data`；`fkRefs` 列名非空；`cardinality` 枚举），既有多余字段仍 `passthrough`
- `core/src/datamodel.ts`：`entityNaturalKey()`、`parseNaturalKey()`、`entityCardSize()`、`columnCategory()`、`deriveCardinality()`、`suggestFkMapping()`、`sanitizeColumnFlags()`
- 命令：`createEntity`、`renameEntity`、`addColumn`、`updateColumn`、`renameColumn`、`removeColumn`、`moveColumn`、`setFkRefs`、`setCardinality`、`applyImport`（支持补丁与快照两种形态）
- 类型变更时清理失效标记：自增仅保留在数值类型上，其它不兼容组合同步清除并返回提示文案
- 读取校正：`text`/`id`/`size.h` 三者按 `spec.md` 7.1 规则校正，不拒绝加载；混入的非实体节点保留渲染
- 重命名级联按 `spec.md` 7.4 的五步一次完成，含冲突检测

完成判据：写一份含 5 张表、复合外键、改名的文档，保存重开后 zod 校验通过；改名后所有引用一致；单测覆盖冲突与级联。

依赖：无（与 W1 并行）。

风险：级联遗漏导致悬空引用。对策：所有改名必须经由命令层，禁止 UI 直接改 `node.id`；单测对五处引用逐一断言。

---

### W3 · 实体卡片渲染与内联编辑

**目标**：看得懂、改得动。

交付：
- `renderer/src/canvas/EntityNode.tsx`：表头 / 字段区 / 表尾，逻辑与物理两套密度（CSS 类切换）
- 字段行组件：主/外键标记、类型着色、`NOT NULL` / 默认值 / 自增 / 唯一徽章
- 内联编辑：表名、字段名、类型、默认值四处可编辑单元格；Enter / Tab / Esc 行为按 `spec.md` 5.2；命中区互斥（表头 / 单元格 / 行空白 / 卡片空白），同一时刻只允许一个编辑态
- 空表引导行与「+ 添加字段」行
- 徽章可点击切换主键 / 唯一 / 非空 / 自增，悬浮给提示
- 字段行首拖拽手柄排序（拖动期只改视觉顺序，松手提交一次命令）
- 行选中态：单击行空白选中，属性面板定位该字段，`Delete` 删字段，`↑`/`↓` 换行，`Enter` 编辑该行名称
- Tab 在最后一格跳到「+ 添加字段」并新增一行
- 右键菜单：主键、唯一、可空、自增、上移、下移、复制字段、复制字段名、删除；表头右键复制表名与自然键
- 悬浮 / 选中实体时高亮关联外键线与对端实体，其余淡化 40%；连线层级在卡片之下，选中线临时置顶
- 内部滚动：字段数达到 21 行时纵向滚动，内容超宽时横向滚动，统一 `nodrag nowheel`，`Shift + 滚轮` 横向
- 概览密度：缩放低于 0.5 时字段区折叠为「N 个字段」，仅保留表头，由缩放推导不入文档
- 拖动整张卡片仅允许从表头、表尾、卡片内边距开始；字段行内按下只做选中或排序
- `entityCardSize()` 参与 `NodeResizer` 与布局，字段增删后高度重算并写回 `size`
- **两视图同尺寸**：表尾在逻辑视图留白，切换视图不改卡片尺寸、不重排、不重算布线
- 属性面板：选中实体时显示 schema、字段表格与顺序调整
- 配色：卡片沿用文档配色方案，外键字段高亮条取源实体配色

完成判据：新建实体后可在卡片内完成「加字段 → 改名 → 设主键 → 拖拽调序 → 删除」全流程，每一步可撤销；20 行以上排序不用右键；200 字段文档滚动 60fps；悬浮表时关联线与对端高亮且不重排；切换视图后卡片位置与尺寸不变。

依赖：W2。

风险：内联编辑与画布拖动、框选冲突。对策：编辑态单元格统一 `nodrag nopan nowheel`，仅文本输入区接收指针；编辑结束才提交一次命令。

---

### W4 · DDL 导入弹窗与 diff 合并

**目标**：把粘贴的 DDL 变成图上可继续修改的结构，且不破坏手工成果。

交付：
- `ui/src/editor/ImportDdlDialog.tsx`：粘贴区、方言选择、解析状态、差异预览、应用
- 粘贴后 500ms 自动解析（停止输入触发），文本或方言变化时清空旧结果
- 解析走 Worker（`apps/desktop/src/renderer/workers/sql-parse.worker.ts`），超过 200ms 显示进度与「取消解析」
- `convert/sql/diff.ts`：按自然键比对，产出 `{ added, changed, removed }`，含字段级摘要与展开明细
- 「保留本地」开关（等价于跳过该表），避免用户被「跳过」措辞卡住
- 合并应用：单条命令；新增表布局到空位；已有表保留 `positions` 与 `pinned`；消失表默认不删
- 撤销形态：常规走差异补丁，超过 100 张表或补丁序列化超过 2MB 时降级为结构快照命令，仍为一步撤销
- 字段顺序变化显式标注「字段顺序将被重排」，不静默覆盖手工顺序
- 应用后关窗 + toast「已导入 新增 3 · 更新 5」+ 撤销按钮
- 未识别语句提示（弹窗底部 + 编辑器顶部），可展开查看原文、可一键丢弃
- 解析失败分级：阻断级禁用应用，部分失败允许应用并在按钮上标注未识别数量；失败时高亮出错行并移动光标
- 「替换现有结构」开关：默认关闭，开启后消失表必删，应用前二次确认删除数量
- 大小写合并提示：MySQL 归一化后合并的同名表要显式告知
- 应用后置 dirty，走既有自动保存与关闭前保护
- 布局：无外键依赖时网格排布；视图自适应缩放下限 0.5
- 悬空外键整体进 `unrecognized` 并标注，不建线不建占位节点
- 非数据模型文档时的「先建文档」分支

完成判据：`spec.md` 场景 S1、S4 全流程可用；粘贴后无需点按钮即可看到结果；应用后可一次撤销回到导入前，撤销入口就在 toast 里；重复导入同一份 DDL 时 diff 为空。

依赖：W1、W2、W3（需要卡片尺寸参与布局）。

风险：diff 误判导致重复建表或误删字段。对策：比对键只认自然键与列名，大小写敏感；先写纯函数单测，再接 UI。

---

### W5 · DDL 导出弹窗

**目标**：导出结果能直接执行，往返不丢信息。

交付：
- `convert/sql/generate.ts`：拓扑排序、内联外键、循环外键拆 `ALTER`、表选项与索引回填、注释输出
- 方言模板：MySQL 反引号 + `ENGINE` / `CHARSET`；PG 双引号 + `COMMENT ON`
- `ui/src/editor/ExportDdlDialog.tsx`：选项、提示清单、只读预览、复制、另存为
- 提示项可点击定位：实体类问题选中并居中该卡片，映射类问题打开外键映射浮层
- 切换方言即时重算预览与提示清单，不留过期警告
- 预览顶部说明「只读；复制后可自由编辑」
- 复制与另存成功后 toast 反馈，另存 toast 附「在 Finder 中显示」，失败时说明原因
- 大文件预览分段渲染
- 提示清单收集（无字段映射的关系、方言不支持的透传、空表、重复自然键）

完成判据：导入 fixture 后导出，再导入得到等价结构；含循环外键的 schema 导出语句通过解析器复解析且拓扑顺序正确。

依赖：W1、W4。

风险：透传回填顺序错乱导致选项语义变化。对策：透传片段按原出现顺序保存，生成时按表内原序输出；fixture 做字符串级快照。

---

### W6 · 视图切换与入口收尾

**目标**：把两条查看路径与新建入口补齐。

交付：
- 顶栏「逻辑 / 物理」分段控件，写入 `meta.viewMode`，不进入撤销栈
- 切换时保持视口中心与缩放，卡片尺寸由 W3 的统一高度保证不变
- 新建文件弹窗放开 ER / 数据库图，创建后按类型设定 `preset` 与默认视图
- 数据模型文档的入口收口：形状面板只显示实体、双击空白建实体、粘贴非实体内容被拒绝
- 混入的非实体节点在读取后标记为「非数据模型节点」，导入导出忽略并计数
- 表名搜索 `Cmd+F`：只索引实体名，输入即过滤，回车选中并居中
- 该类型只有空白起步结构时自动跳过该步（向导 3 步），并记住本次会话上次选择的类型；顶栏主按钮沿用该类型创建
- 形状面板新增「实体」图元
- 画布空状态卡片：`粘贴 SQL 导入` / `新建表` 两个入口，出现实体后自动消失
- 浮出工具条对 `kind: "fk"` 显示基数切换
- 外键线的手工创建时自动套用映射建议（`suggestFkMapping`）并标注「已自动匹配」
- 双击外键线打开映射浮层，下拉支持搜索并按匹配度排序
- 属性面板基数控件显示「自动推导 / 当前」并提供「恢复自动」
- 文档菜单补「导入 DDL」「导出 DDL」入口；M2 不新增快捷键（`spec.md` C-8）

完成判据：`spec.md` 4.1–4.6、6.1–6.3、十一节的控件全部可用；切换视图后 `structure` / `layout` 哈希不变，卡片位置与尺寸不变；空文档能一步进入导入或建表；数据模型文档内找不到创建普通节点的入口；`Cmd+F` 能定位到任意一张表。

依赖：W3、W4、W5。

---

### W7 · 验收与回归

**目标**：按 `validation.md` 全量过一遍并留存证据。

交付：
- fixture 集合与往返等价脚本 `scripts/sql-roundtrip.mjs`
- 性能记录（解析、首帧、滚动、导出）
- 缺陷清单与修复
- 验收报告（含未通过项的结论）

完成判据：`validation.md` 中所有 P0 用例通过，A-01 至 A-17 全绿。

依赖：全部。

## 三、依赖关系

```
W0 → W1 ──┐
W2 ───────┴→ W3 → W4 → W5 → W6 → W7
```

W1 与 W2 可并行：前者只产出中间模型，后者只扩展文档模型，交界处是 `EntityModel → DiagramNode` 的映射函数，放在 W2 末尾一次写定。

## 四、关键技术落地方案

### 4.1 解析器的取舍

`node-sql-parser` 覆盖 MySQL / PG 的 `CREATE TABLE` 较完整，但对 `CREATE INDEX`、`COMMENT ON`、`ALTER TABLE ... ADD CONSTRAINT` 支持有限。W0 探针按语句类型分别统计覆盖率，策略分三档：

1. 能解析的：走 AST 归一
2. 结构简单但解析器不认的（`CREATE INDEX`、`COMMENT ON`）：自研正则受限解析，只提取归属表与原始文本
3. 其余：整体进 `unrecognized`，导出时原样回填

不在 W0 就承诺 100% 覆盖，宪章第 8 条只要求「不静默丢弃」。

### 4.2 AST 归一化

`normalize.ts` 只做一件事：把方言 AST 压成与方言无关的 `EntityModel`。类型字符串一律取原文，不做抽象；`category` 由 `columnCategory(type)` 在渲染时推导，不落文档。

### 4.3 自然键与改名级联

`renameEntity` 是唯一允许改 `node.id` 的入口，内部按顺序处理：节点字段 → `layout.positions` 键 → 边端点 → 分组成员 → `pinned`。冲突检测前置，冲突则整条命令不生效。

字段改名的连带清理（`fkRefs`、`raw.indexes` 中的同名列）在同一条命令内完成，避免出现「改了名字但外键断了」的中间态。

### 4.4 卡片尺寸是共享事实

`entityCardSize(node)` 同时被三处使用：渲染、`NodeResizer`、布局请求。高度 = 36 + 26 × 行数 + 24，超过 600 时锁定并内部滚动。布局层不接受渲染层测量值，避免布局与渲染不一致。

### 4.5 diff 与合并

diff 是纯函数，输入「文档 + `EntityModel[]`」，输出 `MergeDiff`。合并应用是单条命令：先算目标结构，再一次性 `dispatch`，因此一次撤销即可回退整个导入。

比对字段：字段集合与顺序、类型、`nullable`、`pk`、`unique`、`defaultValue`、外键映射、透传片段。坐标、尺寸、配色不参与。

### 4.6 生成器

生成分两遍：第一遍建表（含无环外键），第二遍追加 `ALTER TABLE` 与 `COMMENT ON`。拓扑排序失败（存在环）时不报错，而是把环上的边整体挪到第二遍，这正是循环外键的标准处理方式。

### 4.7 透传通道

透传片段以字符串数组保存，按原出现顺序。导出时按表合并，`unrecognized` 统一追加到文件末尾的注释块前。任何片段都不会被重新格式化，保证「原文进、原文出」。

### 4.8 Worker 与主线程边界

解析在 Worker 中执行，输入是原始文本与方言，输出是可结构化克隆的普通对象；不把 AST 传回主线程。`packages/convert` 不引用 DOM，Worker 入口放在 `apps/desktop` 侧，便于 Web 端后续替换。

## 五、主要新增文件

```
packages/convert/
  package.json
  src/types.ts                 中间模型、diff、提示
  src/index.ts                 格式注册与统一接口
  src/sql/parse.ts             node-sql-parser 封装与错误定位
  src/sql/normalize.ts         AST → EntityModel
  src/sql/dialect.ts           方言特征、标识符引用、自动识别
  src/sql/diff.ts              自然键比对与合并计划
  src/sql/generate.ts          拓扑排序与 DDL 生成
  src/sql/raw.ts               透传片段提取与回填
  src/sql/*.test.ts

packages/core/src/
  datamodel.ts                 自然键、卡片尺寸、基数推导、映射建议
  datamodel.test.ts

packages/renderer/src/canvas/
  EntityNode.tsx               卡片容器与两种密度
  EntityColumnRow.tsx          字段行、内联编辑、徽章点击、拖拽手柄
  EntityColumnMenu.tsx         字段右键菜单

packages/ui/src/editor/
  ImportDdlDialog.tsx
  ExportDdlDialog.tsx
  ViewModeSwitch.tsx
  FkMappingPopover.tsx         外键映射浮层（与属性面板共用控件）
  EmptyStateCard.tsx           空文档引导卡片
  EntitySearch.tsx             `Cmd+F` 表名搜索

packages/ui/src/common/
  Toast.tsx                    全局轻提示（导入成功含撤销、复制、另存）

apps/desktop/src/renderer/
  workers/sql-parse.worker.ts

scripts/
  sql-probe.mjs                覆盖率探针
  sql-roundtrip.mjs            往返等价断言

tests/fixtures/sql/
  mysql-production.sql
  postgres-production.sql
  circular-fk.sql
  composite-fk.sql
```

## 六、风险与对策

| 风险 | 触发点 | 对策 |
|---|---|---|
| 解析覆盖率不达标 | W0 | 探针先行；受限正则补丁；其余进 `unrecognized`，不静默丢弃 |
| 改名级联遗漏 | W2 | 唯一入口 `renameEntity`；五处引用逐一单测 |
| 内联编辑抢走画布手势 | W3 | 编辑区 `nodrag nopan nowheel`；编辑结束统一提交；命中区互斥 |
| 切换视图导致布局跳动 | W3/W6 | 两视图卡片尺寸完全一致，表尾留白；切换不动坐标、不重算布线 |
| diff 误判造成误删字段 | W4 | 纯函数 + fixture 单测；消失项默认不删 |
| 循环外键导出不可执行 | W5 | 环上边统一拆 `ALTER`；导出语句做复解析断言 |
| 大 schema 渲染卡顿 | W3/W4 | 卡片内滚动；Worker 解析；预览分段渲染 |
| 卡片高度与布局不一致 | W3/W6 | 尺寸由 `entityCardSize` 单点计算，渲染与布局共用 |
| 透传片段被重新格式化 | W5 | 透传一律字符串原样保存与输出，禁止二次解析 |
| 导入后用户不知是否生效 | W4 | 应用后 toast + 内嵌撤销；撤销后再给一次反馈 |
| 提示只报数字不给去路 | W5 | 每条提示可点击定位到实体或映射浮层 |
| 大导入补丁撑爆撤销栈 | W2/W4 | `applyImport` 双形态：补丁 / 快照；阈值 100 表或 2MB，验证加内存用例 |
| 数据模型文档出现普通节点入口 | W6 | 形状面板按 kind 过滤；双击空白按 kind 分派；粘贴做类型过滤，入口收口有单测 |
| 关联高亮引起大规模重绘 | W3 | 只切 CSS 类与不透明度，不重挂载节点；200 表悬浮时帧率不得低于 55fps |

## 七、不在本计划内

- 直连数据库、执行 SQL
- 视图 / 存储过程 / 触发器 / 分区语义化
- 跨方言类型映射
- ER 图的鸦爪符号绘制
- 数据模型内容模板与示例库
- `.sql` 文件选择器与拖拽导入
- Mermaid / PlantUML（M3）
