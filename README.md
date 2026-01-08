# 学生管理系统

一个使用 React + SQL.js + Electron 构建的简约学生管理系统，支持班级和学生的增删改查操作。

## 功能特点

- 📚 **班级管理**: 创建、编辑、删除班级
- 👨‍🎓 **学生管理**: 添加、修改、删除学生信息
- 🔍 **搜索功能**: 按姓名或学号搜索学生
- 📊 **数据统计**: 实时显示学生总数、班级总数、男女生人数
- 💾 **本地存储**: 数据保存在本地 SQLite 数据库
- 🎨 **简约UI**: 蓝色主题的现代化界面设计

## 技术栈

- **前端框架**: React 18
- **样式**: Tailwind CSS
- **数据库**: SQLite (通过 SQL.js 在浏览器中运行)
- **桌面应用**: Electron

## 快速开始

### 环境要求

- Node.js >= 16
- npm 或 yarn

### 安装依赖

```bash
cd elejs
npm install
```

### 开发模式

在浏览器中运行（仅前端）:

```bash
npm start
```

在 Electron 中运行（桌面应用）:

```bash
npm run electron:dev
```

### 打包构建

构建生产版本:

```bash
npm run build
```

打包为桌面应用:

```bash
npm run electron:build
```

打包后的应用将生成在 `dist` 目录中：
- **macOS**: `.dmg` 文件
- **Windows**: `.exe` 安装程序
- **Linux**: `.AppImage` 文件

## 项目结构

```
elejs/
├── electron/           # Electron 主进程文件
│   ├── main.js         # 主进程入口
│   └── preload.js      # 预加载脚本
├── public/
│   └── index.html      # HTML 模板
├── src/
│   ├── components/     # React 组件
│   ├── hooks/          # 自定义 Hooks
│   │   └── useDatabase.js  # 数据库操作 Hook
│   ├── App.js          # 主应用组件
│   ├── index.js        # React 入口
│   └── index.css       # 全局样式
├── package.json
├── tailwind.config.js
└── postcss.config.js
```

## 数据存储

- **浏览器模式**: 数据存储在 `localStorage` 中
- **Electron 模式**: 数据存储在用户数据目录下的 `.db` 文件中
  - macOS: `~/Library/Application Support/student-management-system/`
  - Windows: `%APPDATA%/student-management-system/`
  - Linux: `~/.local/share/student-management-system/`

## 数据库结构

### 班级表 (classes)

| 字段        | 类型     | 说明       |
| ----------- | -------- | ---------- |
| id          | INTEGER  | 主键       |
| name        | TEXT     | 班级名称   |
| description | TEXT     | 班级描述   |
| created_at  | DATETIME | 创建时间   |

### 学生表 (students)

| 字段       | 类型     | 说明           |
| ---------- | -------- | -------------- |
| id         | INTEGER  | 主键           |
| name       | TEXT     | 学生姓名       |
| student_no | TEXT     | 学号           |
| gender     | TEXT     | 性别（男/女）  |
| age        | INTEGER  | 年龄           |
| class_id   | INTEGER  | 所属班级ID     |
| phone      | TEXT     | 联系电话       |
| address    | TEXT     | 家庭地址       |
| created_at | DATETIME | 创建时间       |

## 使用说明

1. **创建班级**: 点击左侧「新建班级」按钮，填写班级名称和描述
2. **添加学生**: 点击右侧「添加学生」按钮，填写学生信息
3. **筛选学生**: 点击左侧班级卡片，右侧会显示该班级的学生
4. **查看全部**: 点击顶部「查看全部学生」可查看所有学生
5. **搜索学生**: 在搜索框中输入姓名或学号进行搜索

## 注意事项

- 删除班级时，该班级下的学生不会被删除，但会失去班级关联
- 数据会自动保存，无需手动保存
- 首次加载可能需要几秒钟下载 SQL.js WASM 文件

## License

MIT