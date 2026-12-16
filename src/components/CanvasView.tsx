import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { ReactFlow, Background, Controls, MiniMap, Handle, Position, addEdge, useNodesState, useEdgesState, type Node, type Edge, type NodeProps, type Connection, type NodeTypes } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { NuqtaStorageEngine } from '../lib/storage';

type NoteData = { title: string; body: string; color: string; onChange: (id: string, patch: Partial<NoteData>) => void };
type NoteNodeType = Node<NoteData, 'note'>;
type SavedNode = { id: string; x: number; y: number; title: string; body: string; color: string };
type SavedEdge = { id: string; from: string; to: string };
type SavedCanvas = { nodes: SavedNode[]; edges: SavedEdge[] };
const COLORS = ['#8b5cf6', '#0d9488', '#d97706', '#3b82f6', '#e11d48'];

function loadSaved(): SavedCanvas {
  return NuqtaStorageEngine.getCanvasBoard();
}

const NoteCard = memo(({ id, data, selected }: NodeProps<NoteNodeType>) => (
  <article className="nq-canvas-note" style={{ borderColor: selected ? data.color : 'var(--border)', boxShadow: selected ? `0 0 0 2px ${data.color}30, 0 8px 28px #0002` : '0 4px 18px #0001' }}>
    <Handle type="target" position={Position.Top} className="nq-canvas-handle" />
    <div className="nq-canvas-note-bar" style={{ background: data.color }} />
    <input className="nq-canvas-note-title nodrag" value={data.title} aria-label="عنوان الملاحظة" onChange={(e) => data.onChange(id, { title: e.target.value })} placeholder="عنوان الملاحظة" />
    <textarea className="nq-canvas-note-body nodrag" value={data.body} aria-label="محتوى الملاحظة" onChange={(e) => data.onChange(id, { body: e.target.value })} placeholder="اكتب هنا…" />
    <Handle type="source" position={Position.Bottom} className="nq-canvas-handle" />
  </article>
));
NoteCard.displayName = 'CanvasNoteCard';
const nodeTypes: NodeTypes = { note: NoteCard };

export function CanvasView() {
  const isAr = document.documentElement.lang === 'ar' || document.documentElement.dir === 'rtl';
  const [initial] = useState<SavedCanvas>(loadSaved);
  const [search, setSearch] = useState('');
  const [nodes, setNodes, onNodesChange] = useNodesState<NoteNodeType>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [ready, setReady] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const updateNote = useCallback((id: string, patch: Partial<NoteData>) => setNodes((current) => current.map((node) => node.id === id ? { ...node, data: { ...node.data, ...patch } } : node)), [setNodes]);
  useEffect(() => {
    setNodes(initial.nodes.map((item) => ({ id: item.id, type: 'note', position: { x: item.x, y: item.y }, data: { title: item.title, body: item.body, color: item.color, onChange: updateNote }, style: { width: 280 } })));
    setEdges(initial.edges.map((item) => ({ id: item.id, source: item.from, target: item.to, type: 'smoothstep', style: { stroke: 'var(--accent-strong)', strokeWidth: 2 } })));
    setReady(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!ready) return;
    const data: SavedCanvas = { nodes: nodes.map((n) => ({ id: n.id, x: n.position.x, y: n.position.y, title: n.data.title, body: n.data.body, color: n.data.color })), edges: edges.map((e) => ({ id: e.id, from: e.source, to: e.target })) };
    setSaveFailed(!NuqtaStorageEngine.saveCanvasBoard(data));
  }, [nodes, edges, ready]);

  const addNote = useCallback(() => {
    const id = crypto.randomUUID();
    const newNode: NoteNodeType = { id, type: 'note', position: { x: 100 + nodes.length * 32, y: 100 + nodes.length * 26 }, data: { title: isAr ? 'ملاحظة جديدة' : 'New note', body: '', color: COLORS[nodes.length % COLORS.length], onChange: updateNote }, style: { width: 280 }, selected: true };
    setNodes((current) => [...current.map((n) => ({ ...n, selected: false })), newNode]);
  }, [isAr, nodes.length, setNodes, updateNote]);
  const addTextCard = useCallback(() => {
    const id = crypto.randomUUID();
    const newNode: NoteNodeType = { id, type: 'note', position: { x: 180 + nodes.length * 28, y: 160 + nodes.length * 20 }, data: { title: isAr ? 'عنوان' : 'Heading', body: isAr ? 'اكتب شرحًا أو نصًا هنا…' : 'Write some context here…', color: '#64748b', onChange: updateNote }, style: { width: 300 }, selected: true };
    setNodes((current) => [...current.map((n) => ({ ...n, selected: false })), newNode]);
  }, [isAr, nodes.length, setNodes, updateNote]);
  const duplicate = useCallback(() => {
    const selected = nodes.filter((n) => n.selected);
    if (!selected.length) return;
    setNodes((current) => [...current.map((n) => ({ ...n, selected: false })), ...selected.map((n) => ({ ...n, id: crypto.randomUUID(), selected: true, position: { x: n.position.x + 45, y: n.position.y + 45 }, data: { ...n.data, onChange: updateNote } }))]);
  }, [nodes, setNodes, updateNote]);
  const remove = useCallback(() => {
    const ids = new Set(nodes.filter((n) => n.selected).map((n) => n.id));
    if (!ids.size) return;
    setNodes((cur) => cur.filter((n) => !ids.has(n.id))); setEdges((cur) => cur.filter((e) => !ids.has(e.source) && !ids.has(e.target)));
  }, [nodes, setNodes, setEdges]);
  const onConnect = useCallback((connection: Connection) => setEdges((cur) => addEdge({ ...connection, type: 'smoothstep', style: { stroke: 'var(--accent-strong)', strokeWidth: 2 } }, cur)), [setEdges]);
  const visibleNodes = useMemo(() => nodes.map((node) => ({ ...node, hidden: !!search.trim() && !(node.data.title + ' ' + node.data.body).toLowerCase().includes(search.trim().toLowerCase()) })), [nodes, search]);
  const selectedCount = nodes.filter((n) => n.selected).length;

  return <section className="nq-canvas-page" dir={isAr ? 'rtl' : 'ltr'}>
    <style>{`.nq-canvas-page{display:flex;flex-direction:column;gap:12px;min-height:calc(100vh - 190px);height:calc(100vh - 190px);max-height:1100px;color:var(--text);position:relative}.nq-canvas-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.nq-canvas-head h1{margin:0;font-size:23px;font-weight:800}.nq-canvas-head p{margin:4px 0 0;color:var(--muted);font-size:12px}.nq-canvas-shell{display:flex;flex:1;min-height:360px;border:1px solid var(--border);border-radius:16px;overflow:hidden;background:var(--panel)}.nq-canvas-tools{width:56px;flex:0 0 56px;display:flex;flex-direction:column;align-items:center;gap:7px;padding:10px 6px;background:var(--bg);border-inline-end:1px solid var(--border)}.nq-canvas-tools button{width:40px;height:40px;border:1px solid var(--border);border-radius:10px;background:var(--panel);color:var(--text);font-size:18px;cursor:pointer;display:grid;place-items:center}.nq-canvas-tools button.active,.nq-canvas-tools button.primary{background:var(--accent);color:white;border-color:transparent}.nq-canvas-tools button:disabled{opacity:.35;cursor:not-allowed}.nq-canvas-tool-tip{font-size:10px;color:var(--muted);text-align:center;line-height:1.3}.nq-canvas-board{flex:1;min-width:0;min-height:0;background:var(--panel)}.nq-canvas-note{height:100%;min-height:155px;display:flex;flex-direction:column;position:relative;overflow:visible;border:1px solid var(--border);border-radius:12px;background:var(--panel)}.nq-canvas-note-bar{height:5px;border-radius:11px 11px 0 0}.nq-canvas-note-title{border:0;outline:0;background:transparent;color:var(--text);font:inherit;font-size:14px;font-weight:750;padding:12px 13px 6px;width:100%;box-sizing:border-box}.nq-canvas-note-body{flex:1;min-height:110px;resize:vertical;border:0;outline:0;background:transparent;color:var(--muted);font:inherit;font-size:13px;line-height:1.65;padding:4px 13px 12px;box-sizing:border-box}.nq-canvas-handle{width:10px;height:10px;background:var(--accent);border:2px solid var(--panel)}.nq-canvas-page .react-flow__controls button{background:var(--panel);fill:var(--text);border-color:var(--border)}.nq-canvas-page .react-flow__minimap{background:var(--panel);border:1px solid var(--border);border-radius:9px}.nq-canvas-page .react-flow__attribution{display:none}.nq-canvas-search{border:1px solid var(--border);border-radius:10px;background:var(--panel);color:var(--text);padding:8px 10px;min-width:160px;max-width:260px;font:inherit;font-size:12px;outline:none}.nq-canvas-hint{display:flex;align-items:center;gap:8px;font-size:11px;color:var(--muted);padding:8px 12px;border-top:1px solid var(--border);background:var(--bg)}.nq-canvas-help{position:absolute;z-index:10;inset-inline-start:70px;top:78px;width:min(270px,calc(100% - 90px));padding:14px;border:1px solid var(--border);border-radius:13px;background:var(--panel);box-shadow:0 10px 35px #0002;font-size:12px;line-height:1.8}.nq-canvas-help strong{display:block;margin-bottom:5px;font-size:13px}`}</style>
    <header className="nq-canvas-head"><div><h1>{isAr ? 'Canvas · مساحة الأفكار' : 'Canvas · Ideas workspace'}</h1><p>{isAr ? 'رتّب أفكارك بصريًا. اسحب البطاقات، واكتب داخلها، واربطها ببعض.' : 'Arrange ideas visually. Move cards, edit them, and connect them.'}</p></div><div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><input className="nq-canvas-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={isAr ? '⌕ ابحث في اللوحة…' : '⌕ Search board…'} aria-label="Search canvas"/><span style={{ fontSize: 11, color: 'var(--muted)' }}>{nodes.length} {isAr ? 'بطاقة' : 'cards'} · {edges.length} {isAr ? 'رابط' : 'connections'} · {saveFailed ? (isAr ? 'تعذر الحفظ' : 'Save failed') : `✓ ${isAr ? 'حفظ تلقائي' : 'Saved automatically'}`}</span></div></header>
    <div className="nq-canvas-shell">
      <aside className="nq-canvas-tools" aria-label={isAr ? 'أدوات اللوحة' : 'Canvas tools'}>
        <button className="primary" onClick={addNote} title={isAr ? 'إضافة ملاحظة (بطاقة)' : 'Add note'} aria-label={isAr ? 'إضافة ملاحظة' : 'Add note'}>＋</button><span className="nq-canvas-tool-tip">{isAr ? 'ملاحظة' : 'Note'}</span>
        <button onClick={addTextCard} title={isAr ? 'إضافة بطاقة نص' : 'Add text card'} aria-label={isAr ? 'إضافة بطاقة نص' : 'Add text card'}>T</button><span className="nq-canvas-tool-tip">{isAr ? 'نص' : 'Text'}</span>
        <div style={{ height: 1, width: '80%', background: 'var(--border)', margin: '5px 0' }}/>
        <button onClick={duplicate} disabled={!selectedCount} title={isAr ? 'تكرار المحدد' : 'Duplicate selected'} aria-label={isAr ? 'تكرار المحدد' : 'Duplicate selected'}>⧉</button>
        <button onClick={remove} disabled={!selectedCount} title={isAr ? 'حذف المحدد' : 'Delete selected'} aria-label={isAr ? 'حذف المحدد' : 'Delete selected'}>⌫</button>
        <div style={{ flex: 1 }}/><button className={helpOpen ? 'active' : ''} onClick={() => setHelpOpen((v) => !v)} title={isAr ? 'طريقة الاستخدام' : 'How to use'} aria-label={isAr ? 'طريقة الاستخدام' : 'How to use'}>?</button>
      </aside>
      <div className="nq-canvas-board">
        <ReactFlow nodes={visibleNodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} fitView fitViewOptions={{ padding: 0.28 }} minZoom={0.15} maxZoom={2.5} deleteKeyCode={['Backspace','Delete']} selectionOnDrag panOnDrag={[1]} multiSelectionKeyCode="Shift" proOptions={{ hideAttribution: true }}>
          <Background variant={'dots' as any} gap={22} size={1} color="var(--border)"/><MiniMap pannable zoomable nodeColor={(node) => (node.data as NoteData).color || 'var(--accent)'}/><Controls showInteractive={false}/>
        </ReactFlow>
      </div>
    </div>
    <div className="nq-canvas-hint"><span>ⓘ</span><span>{isAr ? 'اسحب البطاقة لتحريكها · اسحب من النقطة أسفل البطاقة إلى نقطة بطاقة أخرى لربطهما · استخدم عجلة الماوس للتقريب والإبعاد · Shift للتحديد المتعدد' : 'Drag cards to move · Drag a bottom handle to another card to connect · Scroll to zoom · Shift for multi-select'}</span></div>
    {helpOpen && <div className="nq-canvas-help"><strong>{isAr ? 'إزاي تستخدم مساحة الأفكار؟' : 'How to use the canvas'}</strong>{isAr ? <>١. اضغط + لإضافة بطاقة فكرة.<br/>٢. اضغط داخل البطاقة واكتب عنوانها ومحتواها مباشرة.<br/>٣. اسحب البطاقة من جسمها لتحريكها.<br/>٤. لربط فكرتين: اسحب نقطة أسفل بطاقة إلى نقطة أعلى بطاقة أخرى.<br/>٥. استخدم أدوات التكبير أسفل اللوحة، أو حرّك عجلة الماوس.<br/>٦. الحفظ تلقائي على جهازك.</> : <>1. Click + to add a note.<br/>2. Type directly into its title and body.<br/>3. Drag the card to move it.<br/>4. Connect cards by dragging a handle to another card.<br/>5. Zoom with the controls or mouse wheel.<br/>6. Changes save locally automatically.</>}</div>}
  </section>;
}
