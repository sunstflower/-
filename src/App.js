import React, { useState, useEffect, useCallback } from "react";
import initSqlJs from "sql.js";

// 检测是否在 Electron 环境中
const isElectron = () => {
  return window.require !== undefined;
};

// 获取 Electron 的 ipcRenderer（如果可用）
const getIpcRenderer = () => {
  if (isElectron()) {
    try {
      return window.require("electron").ipcRenderer;
    } catch (e) {
      return null;
    }
  }
  return null;
};

// 初始化 SQL.js
const initSQL = async () => {
  const ipcRenderer = getIpcRenderer();

  // 如果在 Electron 中，通过 IPC 获取 wasm 二进制数据
  if (ipcRenderer) {
    try {
      console.log("Loading wasm via IPC...");
      const wasmBase64 = await ipcRenderer.invoke("get-wasm-binary");
      if (wasmBase64) {
        // 将 base64 转换为 Uint8Array
        const binaryString = atob(wasmBase64);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        // 创建 blob URL
        const blob = new Blob([bytes], { type: "application/wasm" });
        const wasmUrl = URL.createObjectURL(blob);

        const SQL = await initSqlJs({
          locateFile: () => wasmUrl,
        });
        console.log("Successfully loaded wasm via IPC");
        return SQL;
      }
    } catch (e) {
      console.log("Failed to load wasm via IPC:", e.message);
    }
  }

  // 浏览器环境或 IPC 失败时，使用普通路径
  const wasmPaths = ["/sql-wasm.wasm", "./sql-wasm.wasm"];

  let lastError;
  for (const wasmPath of wasmPaths) {
    try {
      console.log("Trying to load wasm from:", wasmPath);
      const SQL = await initSqlJs({
        locateFile: () => wasmPath,
      });
      console.log("Successfully loaded wasm from:", wasmPath);
      return SQL;
    } catch (e) {
      console.log("Failed to load from", wasmPath, ":", e.message);
      lastError = e;
    }
  }
  throw lastError;
};

// 数据库初始化 Hook
const useDatabase = () => {
  const [db, setDb] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [dbInfo, setDbInfo] = useState({
    isElectron: false,
    dbPath: "localStorage",
    dbDirectory: "浏览器本地存储",
  });

  useEffect(() => {
    const initDb = async () => {
      try {
        // 初始化 SQL.js
        const SQL = await initSQL();

        let database;
        const ipcRenderer = getIpcRenderer();

        // 检查是否在 Electron 环境
        if (ipcRenderer) {
          try {
            const appInfo = await ipcRenderer.invoke("get-app-info");
            setDbInfo({
              isElectron: true,
              dbPath: appInfo.dbPath,
              dbDirectory: appInfo.dbDirectory,
              platform: appInfo.platform,
            });

            // 尝试从文件读取数据库
            const fileData = await ipcRenderer.invoke("read-db-file");
            if (fileData) {
              database = new SQL.Database(new Uint8Array(fileData));
            }
          } catch (e) {
            console.log("Electron IPC error:", e);
          }
        }

        // 如果没有从 Electron 加载，尝试从 localStorage 加载
        if (!database) {
          const savedDb = localStorage.getItem("studentDb");
          if (savedDb) {
            const uint8Array = new Uint8Array(
              savedDb.split(",").map((x) => parseInt(x)),
            );
            database = new SQL.Database(uint8Array);
          } else {
            database = new SQL.Database();
          }
        }

        // 确保表存在
        database.run(`
          CREATE TABLE IF NOT EXISTS classes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            description TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          )
        `);
        database.run(`
          CREATE TABLE IF NOT EXISTS students (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            student_no TEXT,
            gender TEXT,
            age INTEGER,
            class_id INTEGER,
            phone TEXT,
            address TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE SET NULL
          )
        `);

        setDb(database);
        setLoading(false);
      } catch (err) {
        setError(err.message);
        setLoading(false);
      }
    };

    initDb();
  }, []);

  // 保存数据库
  const saveDb = useCallback(() => {
    if (db) {
      const data = db.export();
      const arr = Array.from(data);

      // 保存到 localStorage
      localStorage.setItem("studentDb", arr.toString());

      // 如果在 Electron 环境，也保存到文件
      const ipcRenderer = getIpcRenderer();
      if (ipcRenderer) {
        ipcRenderer.invoke("save-db-file", arr);
      }
    }
  }, [db]);

  // 打开数据库文件夹
  const openDbFolder = useCallback(async () => {
    const ipcRenderer = getIpcRenderer();
    if (ipcRenderer) {
      try {
        await ipcRenderer.invoke("show-db-file");
      } catch (e) {
        console.error("打开文件夹失败:", e);
      }
    } else {
      alert(
        "此功能仅在桌面应用中可用。\n\n浏览器模式下，数据存储在 localStorage 中。",
      );
    }
  }, []);

  // 导出数据库文件
  const exportDb = useCallback(() => {
    if (db) {
      const data = db.export();
      const blob = new Blob([data], { type: "application/x-sqlite3" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "student_management.db";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
  }, [db]);

  // 导入数据库文件
  const importDb = useCallback((file) => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = async (e) => {
        try {
          const SQL = await initSqlJs({
            locateFile: () => "/sql-wasm.wasm",
          });
          const uint8Array = new Uint8Array(e.target.result);
          const newDb = new SQL.Database(uint8Array);
          setDb(newDb);

          // 保存导入的数据库
          const data = newDb.export();
          const arr = Array.from(data);
          localStorage.setItem("studentDb", arr.toString());

          const ipcRenderer = getIpcRenderer();
          if (ipcRenderer) {
            ipcRenderer.invoke("save-db-file", arr);
          }

          resolve(true);
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(file);
    });
  }, []);

  return {
    db,
    loading,
    error,
    saveDb,
    dbInfo,
    openDbFolder,
    exportDb,
    importDb,
  };
};

// 班级管理组件
const ClassManager = ({ db, saveDb, onSelectClass, selectedClassId }) => {
  const [classes, setClasses] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [editingClass, setEditingClass] = useState(null);
  const [formData, setFormData] = useState({ name: "", description: "" });

  const loadClasses = useCallback(() => {
    if (!db) return;
    try {
      const result = db.exec("SELECT * FROM classes ORDER BY created_at DESC");
      if (result.length > 0) {
        const cols = result[0].columns;
        const rows = result[0].values.map((row) => {
          const obj = {};
          cols.forEach((col, i) => {
            obj[col] = row[i];
          });
          return obj;
        });
        setClasses(rows);
      } else {
        setClasses([]);
      }
    } catch (err) {
      console.error("加载班级失败:", err);
    }
  }, [db]);

  useEffect(() => {
    loadClasses();
  }, [loadClasses]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!formData.name.trim()) return;

    try {
      if (editingClass) {
        db.run("UPDATE classes SET name = ?, description = ? WHERE id = ?", [
          formData.name,
          formData.description,
          editingClass.id,
        ]);
      } else {
        db.run("INSERT INTO classes (name, description) VALUES (?, ?)", [
          formData.name,
          formData.description,
        ]);
      }
      saveDb();
      loadClasses();
      setShowModal(false);
      setEditingClass(null);
      setFormData({ name: "", description: "" });
    } catch (err) {
      console.error("保存班级失败:", err);
    }
  };

  const handleEdit = (cls) => {
    setEditingClass(cls);
    setFormData({ name: cls.name, description: cls.description || "" });
    setShowModal(true);
  };

  const handleDelete = (id) => {
    if (
      window.confirm(
        "确定要删除该班级吗？班级内的学生将不会被删除，但会失去班级关联。",
      )
    ) {
      try {
        db.run("DELETE FROM classes WHERE id = ?", [id]);
        saveDb();
        loadClasses();
        if (selectedClassId === id) {
          onSelectClass(null);
        }
      } catch (err) {
        console.error("删除班级失败:", err);
      }
    }
  };

  const openCreateModal = () => {
    setEditingClass(null);
    setFormData({ name: "", description: "" });
    setShowModal(true);
  };

  return (
    <div className="bg-white rounded-xl shadow-md p-6 card-hover">
      <div className="flex justify-between items-center mb-4">
        <h2 className="text-xl font-semibold text-blue-800">班级管理</h2>
        <button
          onClick={openCreateModal}
          className="bg-blue-500 hover:bg-blue-600 text-white px-4 py-2 rounded-lg btn-transition flex items-center gap-2"
        >
          <svg
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 4v16m8-8H4"
            />
          </svg>
          新建班级
        </button>
      </div>

      <div className="space-y-2 max-h-80 overflow-y-auto">
        {classes.length === 0 ? (
          <p className="text-gray-500 text-center py-8">
            暂无班级，请先创建班级
          </p>
        ) : (
          classes.map((cls) => (
            <div
              key={cls.id}
              className={`p-4 rounded-lg border-2 cursor-pointer transition-all ${
                selectedClassId === cls.id
                  ? "border-blue-500 bg-blue-50"
                  : "border-gray-200 hover:border-blue-300 hover:bg-gray-50"
              }`}
              onClick={() => onSelectClass(cls.id)}
            >
              <div className="flex justify-between items-start">
                <div>
                  <h3 className="font-medium text-gray-800">{cls.name}</h3>
                  {cls.description && (
                    <p className="text-sm text-gray-500 mt-1">
                      {cls.description}
                    </p>
                  )}
                </div>
                <div
                  className="flex gap-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    onClick={() => handleEdit(cls)}
                    className="text-blue-500 hover:text-blue-700 p-1"
                    title="编辑"
                  >
                    <svg
                      className="w-5 h-5"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                      />
                    </svg>
                  </button>
                  <button
                    onClick={() => handleDelete(cls.id)}
                    className="text-red-500 hover:text-red-700 p-1"
                    title="删除"
                  >
                    <svg
                      className="w-5 h-5"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                      />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* 班级表单弹窗 */}
      {showModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl p-6 w-full max-w-md mx-4 shadow-2xl">
            <h3 className="text-lg font-semibold text-blue-800 mb-4">
              {editingClass ? "编辑班级" : "新建班级"}
            </h3>
            <form onSubmit={handleSubmit}>
              <div className="mb-4">
                <label className="block text-gray-700 text-sm font-medium mb-2">
                  班级名称 *
                </label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) =>
                    setFormData({ ...formData, name: e.target.value })
                  }
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-400"
                  placeholder="请输入班级名称"
                  required
                />
              </div>
              <div className="mb-6">
                <label className="block text-gray-700 text-sm font-medium mb-2">
                  班级描述
                </label>
                <textarea
                  value={formData.description}
                  onChange={(e) =>
                    setFormData({ ...formData, description: e.target.value })
                  }
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-400"
                  placeholder="请输入班级描述（可选）"
                  rows={3}
                />
              </div>
              <div className="flex gap-3 justify-end">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 btn-transition"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 btn-transition"
                >
                  {editingClass ? "保存" : "创建"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// 学生管理组件
const StudentManager = ({ db, saveDb, selectedClassId, classes }) => {
  const [students, setStudents] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [editingStudent, setEditingStudent] = useState(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [formData, setFormData] = useState({
    name: "",
    student_no: "",
    gender: "男",
    age: "",
    phone: "",
    address: "",
    class_id: "",
  });

  const loadStudents = useCallback(() => {
    if (!db) return;
    try {
      let query = `
        SELECT students.*, classes.name as class_name
        FROM students
        LEFT JOIN classes ON students.class_id = classes.id
      `;
      const params = [];

      if (selectedClassId) {
        query += " WHERE students.class_id = ?";
        params.push(selectedClassId);
      }

      query += " ORDER BY students.created_at DESC";

      const stmt = db.prepare(query);
      if (params.length > 0) {
        stmt.bind(params);
      }

      const rows = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject());
      }
      stmt.free();

      setStudents(rows);
    } catch (err) {
      console.error("加载学生失败:", err);
    }
  }, [db, selectedClassId]);

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!formData.name.trim()) return;

    try {
      if (editingStudent) {
        db.run(
          `UPDATE students SET
            name = ?, student_no = ?, gender = ?, age = ?,
            phone = ?, address = ?, class_id = ?
          WHERE id = ?`,
          [
            formData.name,
            formData.student_no,
            formData.gender,
            formData.age ? parseInt(formData.age) : null,
            formData.phone,
            formData.address,
            formData.class_id || null,
            editingStudent.id,
          ],
        );
      } else {
        db.run(
          `INSERT INTO students (name, student_no, gender, age, phone, address, class_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            formData.name,
            formData.student_no,
            formData.gender,
            formData.age ? parseInt(formData.age) : null,
            formData.phone,
            formData.address,
            formData.class_id || null,
          ],
        );
      }
      saveDb();
      loadStudents();
      setShowModal(false);
      setEditingStudent(null);
      resetForm();
    } catch (err) {
      console.error("保存学生失败:", err);
    }
  };

  const resetForm = () => {
    setFormData({
      name: "",
      student_no: "",
      gender: "男",
      age: "",
      phone: "",
      address: "",
      class_id: selectedClassId || "",
    });
  };

  const handleEdit = (student) => {
    setEditingStudent(student);
    setFormData({
      name: student.name || "",
      student_no: student.student_no || "",
      gender: student.gender || "男",
      age: student.age || "",
      phone: student.phone || "",
      address: student.address || "",
      class_id: student.class_id || "",
    });
    setShowModal(true);
  };

  const handleDelete = (id) => {
    if (window.confirm("确定要删除该学生吗？")) {
      try {
        db.run("DELETE FROM students WHERE id = ?", [id]);
        saveDb();
        loadStudents();
      } catch (err) {
        console.error("删除学生失败:", err);
      }
    }
  };

  const openCreateModal = () => {
    setEditingStudent(null);
    resetForm();
    setShowModal(true);
  };

  const filteredStudents = students.filter(
    (student) =>
      student.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      student.student_no?.toLowerCase().includes(searchTerm.toLowerCase()),
  );

  const selectedClass = classes.find((c) => c.id === selectedClassId);

  return (
    <div className="bg-white rounded-xl shadow-md p-6 card-hover">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4">
        <div>
          <h2 className="text-xl font-semibold text-blue-800">学生管理</h2>
          {selectedClass && (
            <p className="text-sm text-gray-500 mt-1">
              当前班级:{" "}
              <span className="text-blue-600 font-medium">
                {selectedClass.name}
              </span>
            </p>
          )}
        </div>
        <div className="flex gap-3 w-full sm:w-auto">
          <div className="relative flex-1 sm:flex-initial">
            <input
              type="text"
              placeholder="搜索学生..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full sm:w-64 pl-10 pr-4 py-2 border border-gray-300 rounded-lg"
            />
            <svg
              className="w-5 h-5 text-gray-400 absolute left-3 top-1/2 transform -translate-y-1/2"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
          </div>
          <button
            onClick={openCreateModal}
            className="bg-blue-500 hover:bg-blue-600 text-white px-4 py-2 rounded-lg btn-transition flex items-center gap-2 whitespace-nowrap"
          >
            <svg
              className="w-5 h-5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 4v16m8-8H4"
              />
            </svg>
            添加学生
          </button>
        </div>
      </div>

      {/* 学生表格 */}
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="bg-blue-50 text-blue-800">
              <th className="px-4 py-3 text-left rounded-l-lg">姓名</th>
              <th className="px-4 py-3 text-left">学号</th>
              <th className="px-4 py-3 text-left">性别</th>
              <th className="px-4 py-3 text-left">年龄</th>
              <th className="px-4 py-3 text-left">班级</th>
              <th className="px-4 py-3 text-left">电话</th>
              <th className="px-4 py-3 text-center rounded-r-lg">操作</th>
            </tr>
          </thead>
          <tbody>
            {filteredStudents.length === 0 ? (
              <tr>
                <td colSpan={7} className="text-center py-12 text-gray-500">
                  {searchTerm ? "没有找到匹配的学生" : "暂无学生数据"}
                </td>
              </tr>
            ) : (
              filteredStudents.map((student) => (
                <tr
                  key={student.id}
                  className="border-b border-gray-100 table-row-hover"
                >
                  <td className="px-4 py-3 font-medium text-gray-800">
                    {student.name}
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {student.student_no || "-"}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`px-2 py-1 rounded-full text-xs font-medium ${
                        student.gender === "女"
                          ? "bg-pink-100 text-pink-700"
                          : "bg-blue-100 text-blue-700"
                      }`}
                    >
                      {student.gender || "-"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {student.age || "-"}
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {student.class_name || "-"}
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {student.phone || "-"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2 justify-center">
                      <button
                        onClick={() => handleEdit(student)}
                        className="text-blue-500 hover:text-blue-700 p-1"
                        title="编辑"
                      >
                        <svg
                          className="w-5 h-5"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                          />
                        </svg>
                      </button>
                      <button
                        onClick={() => handleDelete(student.id)}
                        className="text-red-500 hover:text-red-700 p-1"
                        title="删除"
                      >
                        <svg
                          className="w-5 h-5"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                          />
                        </svg>
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* 学生表单弹窗 */}
      {showModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl p-6 w-full max-w-lg mx-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-semibold text-blue-800 mb-4">
              {editingStudent ? "编辑学生" : "添加学生"}
            </h3>
            <form onSubmit={handleSubmit}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-gray-700 text-sm font-medium mb-2">
                    姓名 *
                  </label>
                  <input
                    type="text"
                    value={formData.name}
                    onChange={(e) =>
                      setFormData({ ...formData, name: e.target.value })
                    }
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                    placeholder="请输入姓名"
                    required
                  />
                </div>
                <div>
                  <label className="block text-gray-700 text-sm font-medium mb-2">
                    学号
                  </label>
                  <input
                    type="text"
                    value={formData.student_no}
                    onChange={(e) =>
                      setFormData({ ...formData, student_no: e.target.value })
                    }
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                    placeholder="请输入学号"
                  />
                </div>
                <div>
                  <label className="block text-gray-700 text-sm font-medium mb-2">
                    性别
                  </label>
                  <select
                    value={formData.gender}
                    onChange={(e) =>
                      setFormData({ ...formData, gender: e.target.value })
                    }
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                  >
                    <option value="男">男</option>
                    <option value="女">女</option>
                  </select>
                </div>
                <div>
                  <label className="block text-gray-700 text-sm font-medium mb-2">
                    年龄
                  </label>
                  <input
                    type="number"
                    value={formData.age}
                    onChange={(e) =>
                      setFormData({ ...formData, age: e.target.value })
                    }
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                    placeholder="请输入年龄"
                    min="1"
                    max="150"
                  />
                </div>
                <div>
                  <label className="block text-gray-700 text-sm font-medium mb-2">
                    班级
                  </label>
                  <select
                    value={formData.class_id}
                    onChange={(e) =>
                      setFormData({ ...formData, class_id: e.target.value })
                    }
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                  >
                    <option value="">请选择班级</option>
                    {classes.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-gray-700 text-sm font-medium mb-2">
                    电话
                  </label>
                  <input
                    type="tel"
                    value={formData.phone}
                    onChange={(e) =>
                      setFormData({ ...formData, phone: e.target.value })
                    }
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                    placeholder="请输入电话"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-gray-700 text-sm font-medium mb-2">
                    地址
                  </label>
                  <input
                    type="text"
                    value={formData.address}
                    onChange={(e) =>
                      setFormData({ ...formData, address: e.target.value })
                    }
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                    placeholder="请输入地址"
                  />
                </div>
              </div>
              <div className="flex gap-3 justify-end mt-6">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 btn-transition"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 btn-transition"
                >
                  {editingStudent ? "保存" : "添加"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// 数据库信息组件
const DatabaseInfo = ({ dbInfo, openDbFolder, exportDb, importDb }) => {
  const [showInfo, setShowInfo] = useState(false);
  const fileInputRef = React.useRef(null);

  const handleImport = (e) => {
    const file = e.target.files[0];
    if (file) {
      if (window.confirm("导入数据库将覆盖现有数据，确定要继续吗？")) {
        importDb(file)
          .then(() => {
            alert("数据库导入成功！页面将刷新。");
            window.location.reload();
          })
          .catch((err) => {
            alert("导入失败: " + err.message);
          });
      }
    }
    e.target.value = "";
  };

  return (
    <div className="bg-white rounded-xl shadow-md p-4 card-hover mb-6">
      <div
        className="flex items-center justify-between cursor-pointer"
        onClick={() => setShowInfo(!showInfo)}
      >
        <div className="flex items-center gap-3">
          <div className="bg-blue-100 p-2 rounded-lg">
            <svg
              className="w-5 h-5 text-blue-600"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4m0 5c0 2.21-3.582 4-8 4s-8-1.79-8-4"
              />
            </svg>
          </div>
          <div>
            <h3 className="font-medium text-gray-800">数据库信息</h3>
            <p className="text-xs text-gray-500">
              {dbInfo.isElectron ? "本地文件存储" : "浏览器存储"}
            </p>
          </div>
        </div>
        <svg
          className={`w-5 h-5 text-gray-400 transition-transform ${showInfo ? "rotate-180" : ""}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M19 9l-7 7-7-7"
          />
        </svg>
      </div>

      {showInfo && (
        <div className="mt-4 pt-4 border-t border-gray-100">
          <div className="space-y-3 text-sm">
            <div>
              <span className="text-gray-500">存储模式：</span>
              <span className="text-gray-800 font-medium ml-2">
                {dbInfo.isElectron
                  ? "Electron 本地文件"
                  : "浏览器 LocalStorage"}
              </span>
            </div>
            {dbInfo.isElectron && (
              <>
                <div>
                  <span className="text-gray-500">数据库路径：</span>
                  <p className="text-gray-800 text-xs mt-1 bg-gray-50 p-2 rounded break-all font-mono">
                    {dbInfo.dbPath}
                  </p>
                </div>
                <div>
                  <span className="text-gray-500">存储目录：</span>
                  <p className="text-gray-800 text-xs mt-1 bg-gray-50 p-2 rounded break-all font-mono">
                    {dbInfo.dbDirectory}
                  </p>
                </div>
              </>
            )}
          </div>

          <div className="flex flex-wrap gap-2 mt-4">
            {dbInfo.isElectron && (
              <button
                onClick={openDbFolder}
                className="flex items-center gap-1 px-3 py-1.5 bg-blue-50 text-blue-600 rounded-lg hover:bg-blue-100 transition-colors text-sm"
              >
                <svg
                  className="w-4 h-4"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M5 19a2 2 0 01-2-2V7a2 2 0 012-2h4l2 2h4a2 2 0 012 2v1M5 19h14a2 2 0 002-2v-5a2 2 0 00-2-2H9a2 2 0 00-2 2v5a2 2 0 01-2 2z"
                  />
                </svg>
                打开文件夹
              </button>
            )}
            <button
              onClick={exportDb}
              className="flex items-center gap-1 px-3 py-1.5 bg-green-50 text-green-600 rounded-lg hover:bg-green-100 transition-colors text-sm"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                />
              </svg>
              导出数据库
            </button>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1 px-3 py-1.5 bg-orange-50 text-orange-600 rounded-lg hover:bg-orange-100 transition-colors text-sm"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
                />
              </svg>
              导入数据库
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".db,.sqlite,.sqlite3"
              onChange={handleImport}
              className="hidden"
            />
          </div>
        </div>
      )}
    </div>
  );
};

// 统计卡片组件
const StatsCard = ({ title, value, icon, color }) => {
  const colorClasses = {
    blue: "bg-blue-500",
    green: "bg-green-500",
    purple: "bg-purple-500",
    orange: "bg-orange-500",
  };

  return (
    <div className="bg-white rounded-xl shadow-md p-6 card-hover">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-gray-500 text-sm">{title}</p>
          <p className="text-3xl font-bold text-gray-800 mt-1">{value}</p>
        </div>
        <div className={`${colorClasses[color]} p-4 rounded-xl`}>{icon}</div>
      </div>
    </div>
  );
};

// 主应用组件
function App() {
  const {
    db,
    loading,
    error,
    saveDb,
    dbInfo,
    openDbFolder,
    exportDb,
    importDb,
  } = useDatabase();
  const [selectedClassId, setSelectedClassId] = useState(null);
  const [classes, setClasses] = useState([]);
  const [stats, setStats] = useState({ totalStudents: 0, totalClasses: 0 });

  // 加载统计数据
  useEffect(() => {
    if (!db) return;

    const loadStats = () => {
      try {
        const studentsResult = db.exec(
          "SELECT COUNT(*) as count FROM students",
        );
        const classesResult = db.exec("SELECT COUNT(*) as count FROM classes");
        const classListResult = db.exec(
          "SELECT * FROM classes ORDER BY created_at DESC",
        );

        setStats({
          totalStudents:
            studentsResult.length > 0 ? studentsResult[0].values[0][0] : 0,
          totalClasses:
            classesResult.length > 0 ? classesResult[0].values[0][0] : 0,
        });

        if (classListResult.length > 0) {
          const cols = classListResult[0].columns;
          const rows = classListResult[0].values.map((row) => {
            const obj = {};
            cols.forEach((col, i) => {
              obj[col] = row[i];
            });
            return obj;
          });
          setClasses(rows);
        }
      } catch (err) {
        console.error("加载统计数据失败:", err);
      }
    };

    loadStats();

    // 设置定时刷新
    const interval = setInterval(loadStats, 1000);
    return () => clearInterval(interval);
  }, [db]);

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-blue-100 flex items-center justify-center">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-blue-600 font-medium">正在加载数据库...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-blue-100 flex items-center justify-center">
        <div className="bg-white rounded-xl shadow-lg p-8 max-w-md mx-4">
          <div className="text-red-500 text-center">
            <svg
              className="w-16 h-16 mx-auto mb-4"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
            <h2 className="text-xl font-semibold mb-2">数据库加载失败</h2>
            <p className="text-gray-600">{error}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-blue-100">
      {/* 头部导航 */}
      <header className="bg-white shadow-sm border-b border-blue-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="bg-blue-500 p-2 rounded-lg">
                <svg
                  className="w-8 h-8 text-white"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
                  />
                </svg>
              </div>
              <div>
                <h1 className="text-2xl font-bold text-blue-800">
                  学生管理系统
                </h1>
                <p className="text-sm text-gray-500">
                  Student Management System
                </p>
              </div>
            </div>
            <button
              onClick={() => setSelectedClassId(null)}
              className="text-blue-600 hover:text-blue-800 font-medium btn-transition"
            >
              查看全部学生
            </button>
          </div>
        </div>
      </header>

      {/* 主要内容 */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* 统计卡片 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
          <StatsCard
            title="学生总数"
            value={stats.totalStudents}
            color="blue"
            icon={
              <svg
                className="w-6 h-6 text-white"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"
                />
              </svg>
            }
          />
          <StatsCard
            title="班级总数"
            value={stats.totalClasses}
            color="green"
            icon={
              <svg
                className="w-6 h-6 text-white"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
                />
              </svg>
            }
          />
          <StatsCard
            title="男生人数"
            value={(() => {
              if (!db) return 0;
              try {
                const result = db.exec(
                  "SELECT COUNT(*) FROM students WHERE gender = '男'",
                );
                return result.length > 0 ? result[0].values[0][0] : 0;
              } catch {
                return 0;
              }
            })()}
            color="purple"
            icon={
              <svg
                className="w-6 h-6 text-white"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                />
              </svg>
            }
          />
          <StatsCard
            title="女生人数"
            value={(() => {
              if (!db) return 0;
              try {
                const result = db.exec(
                  "SELECT COUNT(*) FROM students WHERE gender = '女'",
                );
                return result.length > 0 ? result[0].values[0][0] : 0;
              } catch {
                return 0;
              }
            })()}
            color="orange"
            icon={
              <svg
                className="w-6 h-6 text-white"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                />
              </svg>
            }
          />
        </div>

        {/* 数据库信息 */}
        <DatabaseInfo
          dbInfo={dbInfo}
          openDbFolder={openDbFolder}
          exportDb={exportDb}
          importDb={importDb}
        />

        {/* 班级和学生管理区域 */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-1">
            <ClassManager
              db={db}
              saveDb={saveDb}
              onSelectClass={setSelectedClassId}
              selectedClassId={selectedClassId}
            />
          </div>
          <div className="lg:col-span-2">
            <StudentManager
              db={db}
              saveDb={saveDb}
              selectedClassId={selectedClassId}
              classes={classes}
            />
          </div>
        </div>
      </main>

      {/* 页脚 */}
      <footer className="bg-white border-t border-blue-100 mt-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <p className="text-center text-gray-500 text-sm">
            学生管理系统 © 2024 | 数据存储于本地
          </p>
        </div>
      </footer>
    </div>
  );
}

export default App;
