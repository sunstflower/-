const { app, BrowserWindow, ipcMain, shell, protocol } = require("electron");
const path = require("path");
const fs = require("fs");
const url = require("url");

let mainWindow;

// 判断是否为开发环境
const isDev = !app.isPackaged;

// 获取数据库文件路径
function getDbPath() {
  const userDataPath = app.getPath("userData");
  return path.join(userDataPath, "student_management.db");
}

// 确保数据目录存在
function ensureDbDirectory() {
  const userDataPath = app.getPath("userData");
  if (!fs.existsSync(userDataPath)) {
    fs.mkdirSync(userDataPath, { recursive: true });
  }
}

// 获取 wasm 文件路径
function getWasmPath() {
  if (isDev) {
    return path.join(__dirname, "../public/sql-wasm.wasm");
  } else {
    return path.join(process.resourcesPath, "sql-wasm.wasm");
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      webSecurity: false,
    },
    title: "学生管理系统",
  });

  // 开发环境加载本地服务器，生产环境加载打包后的文件
  if (isDev) {
    mainWindow.loadURL("http://localhost:3000");
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadURL(
      url.format({
        pathname: path.join(__dirname, "../build/index.html"),
        protocol: "file:",
        slashes: true,
      }),
    );
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// 注册自定义协议来提供 wasm 文件
function registerProtocol() {
  protocol.registerFileProtocol("wasm", (request, callback) => {
    const wasmPath = getWasmPath();
    callback({ path: wasmPath });
  });
}

// IPC: 获取数据库路径
ipcMain.handle("get-db-path", () => {
  return getDbPath();
});

// IPC: 获取数据库目录
ipcMain.handle("get-db-directory", () => {
  return app.getPath("userData");
});

// IPC: 读取数据库文件
ipcMain.handle("read-db-file", () => {
  const dbPath = getDbPath();
  if (fs.existsSync(dbPath)) {
    return fs.readFileSync(dbPath);
  }
  return null;
});

// IPC: 保存数据库文件
ipcMain.handle("save-db-file", (event, data) => {
  ensureDbDirectory();
  const dbPath = getDbPath();
  const buffer = Buffer.from(data);
  fs.writeFileSync(dbPath, buffer);
  return true;
});

// IPC: 在文件管理器中打开数据库目录
ipcMain.handle("open-db-folder", () => {
  const dbPath = getDbPath();
  const dbDir = path.dirname(dbPath);

  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }

  shell.openPath(dbDir);
  return dbDir;
});

// IPC: 在文件管理器中显示数据库文件
ipcMain.handle("show-db-file", () => {
  const dbPath = getDbPath();

  if (fs.existsSync(dbPath)) {
    shell.showItemInFolder(dbPath);
    return { success: true, path: dbPath };
  } else {
    const dbDir = path.dirname(dbPath);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }
    shell.openPath(dbDir);
    return { success: false, path: dbDir, message: "数据库文件尚未创建" };
  }
});

// IPC: 检查是否在 Electron 环境
ipcMain.handle("is-electron", () => {
  return true;
});

// IPC: 获取应用信息
ipcMain.handle("get-app-info", () => {
  return {
    isElectron: true,
    isDev: isDev,
    dbPath: getDbPath(),
    dbDirectory: app.getPath("userData"),
    appVersion: app.getVersion(),
    platform: process.platform,
  };
});

// IPC: 获取 wasm 文件路径
ipcMain.handle("get-wasm-path", () => {
  return getWasmPath();
});

// IPC: 读取 wasm 文件并返回 base64
ipcMain.handle("get-wasm-binary", () => {
  const wasmPath = getWasmPath();
  if (fs.existsSync(wasmPath)) {
    const buffer = fs.readFileSync(wasmPath);
    return buffer.toString("base64");
  }
  return null;
});

app.whenReady().then(() => {
  registerProtocol();
  createWindow();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (mainWindow === null) {
    createWindow();
  }
});
