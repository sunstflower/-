const { contextBridge, ipcRenderer } = require("electron");
const path = require("path");
const fs = require("fs");

// 获取数据库路径
const getDbPath = () => {
  const userDataPath =
    process.env.APPDATA ||
    (process.platform === "darwin"
      ? path.join(process.env.HOME, "Library", "Application Support")
      : path.join(process.env.HOME, ".local", "share"));

  const appFolder = path.join(userDataPath, "student-management-system");

  // 确保目录存在
  if (!fs.existsSync(appFolder)) {
    fs.mkdirSync(appFolder, { recursive: true });
  }

  return path.join(appFolder, "students.db");
};

// 暴露给渲染进程的 API
contextBridge.exposeInMainWorld("electronAPI", {
  // 读取数据库文件
  readDatabase: () => {
    const dbPath = getDbPath();
    if (fs.existsSync(dbPath)) {
      return fs.readFileSync(dbPath);
    }
    return null;
  },

  // 保存数据库文件
  saveDatabase: (data) => {
    const dbPath = getDbPath();
    fs.writeFileSync(dbPath, Buffer.from(data));
    return true;
  },

  // 获取数据库路径
  getDbPath: () => {
    return getDbPath();
  },

  // 检查数据库是否存在
  databaseExists: () => {
    return fs.existsSync(getDbPath());
  },
});
