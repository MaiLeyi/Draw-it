import { BrowserWindow, Menu, type MenuItemConstructorOptions } from "electron";

function send(command: string): void {
  BrowserWindow.getFocusedWindow()?.webContents.send("menu:command", command);
}

/**
 * macOS 保留系统菜单，但快捷键不注册到系统（registerAccelerator: false），
 * 避免与渲染进程的 keydown 处理重复触发。Windows 隐藏菜单，全部走渲染层快捷键。
 */
export function buildMenu(): void {
  if (process.platform !== "darwin") {
    Menu.setApplicationMenu(null);
    return;
  }

  const template: MenuItemConstructorOptions[] = [
    { role: "appMenu" },
    {
      label: "文件",
      submenu: [
        {
          label: "新建文件",
          accelerator: "Cmd+N",
          registerAccelerator: false,
          click: () => send("new-file")
        },
        {
          label: "保存",
          accelerator: "Cmd+S",
          registerAccelerator: false,
          click: () => send("save")
        },
        { type: "separator" },
        {
          label: "导入 DDL",
          click: () => send("import-ddl")
        },
        {
          label: "导出 DDL",
          click: () => send("export-ddl")
        },
        {
          label: "查找表",
          accelerator: "Cmd+F",
          registerAccelerator: false,
          click: () => send("find-table")
        },
        { type: "separator" },
        {
          label: "导出 PNG",
          accelerator: "Cmd+E",
          registerAccelerator: false,
          click: () => send("export")
        },
        {
          label: "返回项目",
          click: () => send("back-to-project")
        },
        { type: "separator" },
        { role: "close" }
      ]
    },
    {
      label: "编辑",
      submenu: [
        {
          label: "撤销",
          accelerator: "Cmd+Z",
          registerAccelerator: false,
          click: () => send("undo")
        },
        {
          label: "重做",
          accelerator: "Shift+Cmd+Z",
          registerAccelerator: false,
          click: () => send("redo")
        },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" }
      ]
    },
    {
      label: "视图",
      submenu: [
        {
          label: "自动布局",
          accelerator: "Shift+Cmd+L",
          registerAccelerator: false,
          click: () => send("layout")
        },
        { type: "separator" },
        { role: "reload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" }
      ]
    },
    { role: "windowMenu" }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
