# 画布与项目体验打磨 · 实施计划

日期：2026-12-25

## 步骤

1. 路由工具
   - `packages/renderer/src/routing.ts` 增加 `insertWaypoint(route, waypoints, at)`：把目标点投影到折线，按沿线距离决定插入次序。
   - 新增 `packages/renderer/src/routing.test.ts` 覆盖空折点插入、中间插入、末尾插入。

2. 连线预览与任意点折点
   - `packages/renderer/src/canvas/EdgeLayer.tsx`
     - 连接预览改用 `routeEdge`；悬停目标节点时按目标矩形计算，否则用零尺寸矩形。
     - 重新连接预览同样改用 `routeEdge`。
     - 抽取折点拖动更新函数 `applyDragMove`。
     - 选中连线后，在线上按下拖动超过阈值即插入折点并进入拖动。

3. 主题合并
   - `packages/ui/src/editor/EditorView.tsx`
     - 「美化」改为「主题」，弹层内加入外观模板网格 + 配色方案网格 + 范围切换。
     - 新增 `applyTemplate`，走 `setTemplate`。
   - `packages/ui/src/editor/Inspector.tsx`
     - 删除 `TemplatePicker` 与 `templateSection`，移除 `dark` 入参。

4. 新建简化与模板引入
   - `packages/ui/src/project/NewFileDialog.tsx`
     - 改为单页：类型网格 + 名称输入；保留上次类型记忆；新增 `initialPreset`。
   - `packages/ui/src/project/ProjectView.tsx`
     - 所有新建入口统一打开对话框；移除 `quickCreate`、下拉「从模板新建」与空状态模板按钮。
   - 新增 `packages/ui/src/editor/TemplateImportDialog.tsx`
     - 列出内容模板，选择后回调 `onApply(templateId)`。
   - `packages/ui/src/editor/EditorView.tsx`
     - 顶栏增加「从模板引入」（数据模型文档隐藏）。
     - 合并模板时重映射节点/连线/分组 id、偏移位置，单次 commit。
   - `packages/ui/src/styles/app.css`
     - 补充主题弹层分区、模板引入弹窗样式。

## 验证

- `pnpm test`
- `npx tsc --noEmit -p packages/renderer/tsconfig.json`
- `npx tsc --noEmit -p packages/ui/tsconfig.json`
- `npx tsc --noEmit -p apps/desktop/tsconfig.json`
- `pnpm build`
- 手动核对：流程图画布连线预览、数据库图画布连线预览、主题弹层、新建入口、模板引入、折点增删拖。
