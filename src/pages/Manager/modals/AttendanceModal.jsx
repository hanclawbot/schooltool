import React, { useState, useEffect, useRef, useCallback } from 'react';
import { CalendarCheck, X, Copy, AlertCircle, Camera, List, MonitorPlay, GraduationCap } from 'lucide-react';
import { toPng } from 'html-to-image';
import { ATTENDANCE_STATUS, ATTENDANCE_CYCLE } from '../../../constants';
import { cn } from '../../../utils/cn';

// 排列模式定義
const VIEW_MODES = [
  { id: 'number',  label: '座號',        icon: List },
  { id: 'teacher', label: '座位(老師視角)', icon: MonitorPlay },
  { id: 'student', label: '座位(學生視角)', icon: GraduationCap },
];

const AttendanceModal = ({ isOpen, onClose, students = [], attendanceRecords, layout, onSave }) => {
  const [selectedDate, setSelectedDate] = useState(new Date().toLocaleDateString('en-CA'));
  const [currentStatus, setCurrentStatus] = useState({});
  const [viewMode, setViewMode] = useState('number');
  const [isCapturing, setIsCapturing] = useState(false);
  const gridRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setCurrentStatus(attendanceRecords?.[selectedDate] || {});
    }
  }, [isOpen, selectedDate, attendanceRecords]);

  const cycleStatus = (studentId) => {
    const current = currentStatus[studentId] || 'present';
    const currentIndex = ATTENDANCE_CYCLE.indexOf(current);
    const nextIndex = (currentIndex + 1) % ATTENDANCE_CYCLE.length;
    setCurrentStatus(prev => ({ ...prev, [studentId]: ATTENDANCE_CYCLE[nextIndex] }));
  };

  const handleSave = () => {
    onSave(selectedDate, currentStatus);
    onClose();
  };

  const setAllStatus = (status) => {
    const newStatus = {};
    students.forEach(s => newStatus[s.id] = status);
    setCurrentStatus(newStatus);
  };

  const handleExportMonth = () => {
    const targetMonth = selectedDate.substring(0, 7);
    const datesInMonth = Object.keys(attendanceRecords || {})
      .filter(date => date.startsWith(targetMonth)).sort();
    if (datesInMonth.length === 0) { alert(`目前 ${targetMonth} 月份尚無點名紀錄。`); return; }
    const sortedStudents = [...students].sort((a, b) => parseInt(a.number) - parseInt(b.number));
    const headers = ['座號', '姓名', ...datesInMonth];
    const rows = sortedStudents.map(s => {
      const cells = datesInMonth.map(date => ATTENDANCE_STATUS[attendanceRecords[date]?.[s.id] || 'present']?.label || '出席');
      return `${s.number}\t${s.name}\t${cells.join('\t')}`;
    });
    const text = [headers.join('\t'), ...rows].join('\n');
    navigator.clipboard.writeText(text).then(() => alert(`已複製 ${targetMonth} 月份的出缺席報表！\n直接貼上 Excel 即可。`));
  };

  // 截圖並讓使用者選擇儲存位置
  const handleCapture = useCallback(async () => {
    if (!gridRef.current) return;
    setIsCapturing(true);
    try {
      const dataUrl = await toPng(gridRef.current, { cacheBust: true, pixelRatio: 2 });
      const blob = await (await fetch(dataUrl)).blob();
      const filename = `點名_${selectedDate}.png`;

      // 嘗試使用 File System Access API (讓使用者選擇儲存位置)
      if (window.showSaveFilePicker) {
        try {
          const handle = await window.showSaveFilePicker({
            suggestedName: filename,
            types: [{ description: 'PNG 圖片', accept: { 'image/png': ['.png'] } }],
          });
          const writable = await handle.createWritable();
          await writable.write(blob);
          await writable.close();
          return;
        } catch (e) {
          // 使用者取消選擇 → 靜默結束
          if (e.name === 'AbortError') return;
          // 其他錯誤 → fallback 到自動下載
        }
      }

      // Fallback：自動下載
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = filename;
      link.click();
    } finally {
      setIsCapturing(false);
    }
  }, [selectedDate]);

  // ── 排列邏輯 ──────────────────────────────────────────────────────────────
  // 依座號排序
  const sortedByNumber = [...students].sort((a, b) => parseInt(a.number) - parseInt(b.number));

  // 依座位表產生二維陣列 (每個元素為 student 或 null)
  const buildSeatGrid = (teacherView) => {
    if (!layout) return null;
    const { rows, cols, seats, voidSeats = [] } = layout;
    // rowIndices = depth indices (0 = front for students)
    const depthIndices = Array.from({ length: cols }, (_, i) => i);
    if (teacherView) depthIndices.reverse();

    return depthIndices.map(r => {
      return Array.from({ length: rows }, (_, ci) => {
        const c = teacherView ? (rows - 1 - ci) : ci;
        const key = `${r}-${c}`;
        if (voidSeats.includes(key)) return { isVoid: true, key };
        const student = students.find(s => s.id === seats[key]);
        return { isVoid: false, key, student: student || null };
      });
    });
  };

  const seatGridTeacher = viewMode === 'teacher' ? buildSeatGrid(true) : null;
  const seatGridStudent = viewMode === 'student' ? buildSeatGrid(false) : null;
  const activeSeatGrid = seatGridTeacher || seatGridStudent;

  // ── 統計 ────────────────────────────────────────────────────────────────
  const stats = Object.values(currentStatus).reduce((acc, status) => {
    acc[status] = (acc[status] || 0) + 1; return acc;
  }, {});
  const presentCount = students.length - Object.keys(currentStatus).length + (stats['present'] || 0);

  if (!isOpen) return null;

  // ── 共用的學生卡片渲染 ───────────────────────────────────────────────────
  const renderStudentCard = (student, key) => {
    if (!student) return (
      <div key={key} className="rounded-xl border-2 border-dashed border-slate-200 dark:border-slate-700 opacity-40 min-h-[80px]" />
    );
    const statusKey = currentStatus[student.id] || 'present';
    const config = ATTENDANCE_STATUS[statusKey] || ATTENDANCE_STATUS['present'];
    return (
      <button
        key={key}
        onClick={() => cycleStatus(student.id)}
        className={cn(
          "relative p-3 rounded-xl border-2 shadow-sm transition-all active:scale-95 flex flex-col items-center gap-1",
          config.bg, config.border, config.color,
          statusKey !== 'present'
            ? "ring-2 ring-offset-2 ring-slate-300 dark:ring-offset-slate-900 dark:ring-slate-600"
            : "hover:border-blue-300 dark:hover:border-blue-500 hover:shadow-md"
        )}
        title="點擊切換狀態：出席 > 請假 > 缺席 > 遲到"
      >
        <div className="absolute top-1.5 right-1.5">{config.icon}</div>
        <div className="w-full flex justify-start">
          <span className="font-mono text-xs font-black opacity-60 bg-black/5 dark:bg-white/10 px-1.5 rounded">{student.number}</span>
        </div>
        <div className="text-base font-bold truncate w-full text-center leading-tight">{student.name}</div>
        <div className="text-xs font-bold px-2 py-0.5 rounded-full bg-white/50 dark:bg-black/20 border border-black/5 dark:border-white/5">
          {config.label}
        </div>
      </button>
    );
  };

  const renderVoidCell = (key) => (
    <div key={key} className="rounded-xl bg-slate-100 dark:bg-slate-800/40 opacity-30 min-h-[80px]" />
  );

  return (
    <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-5xl overflow-hidden flex flex-col max-h-[90vh] border border-slate-200 dark:border-slate-700">

        {/* Header */}
        <div className="p-4 bg-slate-800 dark:bg-slate-950 border-b border-slate-700 flex justify-between items-center text-white shrink-0">
          <div className="flex items-center gap-4">
            <h3 className="font-bold text-xl flex items-center gap-2">
              <CalendarCheck size={24} className="text-emerald-400" /> 點名簿
            </h3>
            <div className="h-6 w-px bg-slate-600" />
            <div className="text-sm flex gap-3 text-slate-300">
              <span>應到 <b className="text-white">{students.length}</b></span>
              <span>實到 <b className="text-emerald-400">{presentCount}</b></span>
              {(stats['personal'] || 0) > 0 && <span>請假 <b className="text-slate-400">{stats['personal']}</b></span>}
              {(stats['absent'] || 0) > 0 && <span>缺席 <b className="text-rose-400">{stats['absent']}</b></span>}
              {(stats['late'] || 0) > 0 && <span>遲到 <b className="text-amber-400">{stats['late']}</b></span>}
            </div>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-slate-700 rounded-full text-slate-300"><X size={20} /></button>
        </div>

        {/* Date, View Mode & Batch Actions */}
        <div className="p-4 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 shrink-0">
          {/* 左側：日期 + 視圖切換 */}
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <label className="font-bold text-slate-600 dark:text-slate-300 text-sm">日期：</label>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="p-2 border border-slate-300 dark:border-slate-600 rounded-lg text-sm font-bold text-slate-700 dark:text-white bg-white dark:bg-slate-700 focus:border-blue-500 outline-none shadow-sm"
              />
            </div>
            {/* 排列模式切換 */}
            <div className="flex items-center bg-slate-200 dark:bg-slate-700 rounded-lg p-0.5 gap-0.5">
              {VIEW_MODES.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  onClick={() => setViewMode(id)}
                  disabled={id !== 'number' && !layout}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-all",
                    viewMode === id
                      ? "bg-white dark:bg-slate-600 text-slate-800 dark:text-white shadow-sm"
                      : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed"
                  )}
                  title={id !== 'number' && !layout ? '尚無座位表資料' : label}
                >
                  <Icon size={13} />
                  <span className="hidden sm:inline">{label}</span>
                </button>
              ))}
            </div>
          </div>
          {/* 右側：全班操作 */}
          <div className="flex gap-2">
            <button onClick={() => setAllStatus('present')} className="px-3 py-2 text-xs font-bold rounded-lg bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-200 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800 shadow-sm transition-all">全班出席</button>
            <button onClick={() => setAllStatus('personal')} className="px-3 py-2 text-xs font-bold rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-600 border border-slate-300 dark:border-slate-600 shadow-sm transition-all">全班請假</button>
          </div>
        </div>

        {/* Student Grid */}
        <div className="p-6 overflow-y-auto bg-slate-100/50 dark:bg-slate-900/50 flex-1">
          <div ref={gridRef} className="bg-slate-100/50 dark:bg-slate-900/50">
            {/* 座號模式 */}
            {viewMode === 'number' && (
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-3">
                {sortedByNumber.map(s => renderStudentCard(s, s.id))}
              </div>
            )}

            {/* 座位表模式 */}
            {activeSeatGrid && (
              <>
                {/* 講台/黑板標示 */}
                <div className="mb-3 mx-auto max-w-fit px-12 py-1.5 rounded-full text-xs font-bold bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 text-center">
                  {viewMode === 'teacher' ? '教室後方 / 布告欄' : '講台 / 黑板'}
                </div>
                <div
                  className="grid gap-2"
                  style={{ gridTemplateColumns: `repeat(${layout.rows}, minmax(0, 1fr))` }}
                >
                  {activeSeatGrid.map((row, ri) =>
                    row.map((cell, ci) =>
                      cell.isVoid
                        ? renderVoidCell(`${cell.key}-void`)
                        : renderStudentCard(cell.student, cell.key)
                    )
                  )}
                </div>
                <div className="mt-3 mx-auto max-w-fit px-12 py-1.5 rounded-full text-xs font-bold bg-pink-100 dark:bg-pink-900/30 text-pink-700 dark:text-pink-300 border border-pink-200 dark:border-pink-800 text-center">
                  {viewMode === 'teacher' ? '講台 / 黑板' : '教室後方 / 布告欄'}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700 flex justify-between items-center shrink-0 flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <button onClick={handleExportMonth} className="flex items-center gap-2 text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 px-3 py-2 rounded-lg text-sm font-bold hover:bg-blue-50 dark:hover:bg-slate-800 transition-colors">
              <Copy size={16} /> 複製本月報表
            </button>
            <button
              onClick={handleCapture}
              disabled={isCapturing}
              className="flex items-center gap-2 text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 px-3 py-2 rounded-lg text-sm font-bold hover:bg-emerald-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              <Camera size={16} /> {isCapturing ? '擷取中…' : '擷取點名圖片'}
            </button>
          </div>
          <div className="flex gap-2 items-center">
            <div className="flex items-center gap-2 text-xs text-slate-400 dark:text-slate-500 mr-2">
              <AlertCircle size={14} />
              點擊卡片循環切換狀態
            </div>
            <button onClick={handleSave} className="px-8 py-2.5 bg-slate-800 dark:bg-slate-700 hover:bg-slate-700 dark:hover:bg-slate-600 text-white font-bold rounded-xl shadow-lg hover:shadow-xl transition-all active:scale-95">
              儲存紀錄
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AttendanceModal;
