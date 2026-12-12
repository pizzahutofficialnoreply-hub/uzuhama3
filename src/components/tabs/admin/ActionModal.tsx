import React, { useEffect, useMemo, useState } from 'react';
import { STATUS_LABEL } from '../../../utils/myFeedback';
import { ACTIONS, OPENINGS, composeReply, emptyForm, type ReplyForm, type ReplyKind } from '../../../utils/replyTemplate';
import { X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useBodyScrollLock } from '../../../utils';

interface ActionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (status: 'approved' | 'rejected' | 'asking', comment: string) => void;
  title?: string;
  /** 제보 종류(영상·게임·버그·제안): 답변 자동 작성 칸이 이에 맞게 바뀜 */
  kind?: ReplyKind;
}

const chip = (on: boolean) => `px-2.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${on ? 'bg-purple-600 text-white border-purple-600' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-transparent hover:bg-zinc-200 dark:hover:bg-zinc-700'}`;
const inp = 'w-full px-3 py-2 text-sm rounded-lg bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 outline-none focus:ring-2 focus:ring-purple-500';

/** 버튼만 눌러 답변 채우기: 시작 인사 · 확인 내용 · 처리 · 마무리(필수) */
function ReplyBuilder({ kind, onFill }: { kind: ReplyKind; onFill: (text: string, status: 'approved' | 'rejected' | 'asking' | null) => void }) {
  const [f, setF] = useState<ReplyForm>(() => emptyForm(kind));
  const set = (p: Partial<ReplyForm>) => setF((x) => ({ ...x, ...p }));
  const acts = ACTIONS[kind];
  const cur = composeReply(kind, f);
  // 처리를 고르면 그 상황의 첫 마무리 멘트를 자동 선택 (마무리는 항상 하나 들어감)
  const closing = cur.closings.includes(f.closing) ? f.closing : cur.closings[0];
  const out = useMemo(() => composeReply(kind, { ...f, closing }), [kind, f, closing]);
  useEffect(() => { onFill(out.text, out.status); }, [out.text, out.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const verdict = kind === 'video' || kind === 'game';
  return (
    <div className="rounded-xl border border-purple-200 dark:border-purple-900/50 bg-purple-50/40 dark:bg-purple-950/20 p-3 space-y-2.5">
      <p className="text-xs font-bold text-purple-700 dark:text-purple-300">답변 자동 작성 · 누르면 아래 칸이 채워져요 (칸을 고치면 다음에 누를 때 다시 채워져요)</p>
      <div className="flex flex-wrap gap-1.5">{OPENINGS[kind].map((o) => <button key={o} type="button" className={chip(f.opening === o)} onClick={() => set({ opening: o })}>{o.replace(/!$/, '')}</button>)}</div>
      {verdict && (
        <>
          {kind === 'video' ? (
            <div className="grid grid-cols-2 gap-1.5">
              <input className={inp} value={f.date} onChange={(e) => set({ date: e.target.value })} placeholder="방송 날짜 (2025년 10월 17일)" />
              <input className={inp} value={f.part} onChange={(e) => set({ part: e.target.value })} placeholder="어느 부분 (노가리 일부)" />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1.5">
              <input className={inp} value={f.game} onChange={(e) => set({ game: e.target.value })} placeholder="게임 이름" />
              <input className={inp} value={f.part} onChange={(e) => set({ part: e.target.value })} placeholder="플레이 어느 부분 (중반부)" />
            </div>
          )}
          {kind === 'video' && <div className="flex flex-wrap gap-1.5">{['생방송', '쇼츠', '편집본', '노가리 일부'].map((p) => <button key={p} type="button" className={chip(f.part === p)} onClick={() => set({ part: p })}>{p}</button>)}</div>}
          <div className="flex gap-1.5"><button type="button" className={chip(f.verdict === 'ok')} onClick={() => set({ verdict: 'ok' })}>맞아요</button><button type="button" className={chip(f.verdict === 'wrong')} onClick={() => set({ verdict: 'wrong' })}>틀렸어요</button></div>
        </>
      )}
      {!verdict && <input className={inp} value={f.detail} onChange={(e) => set({ detail: e.target.value })} placeholder={kind === 'bug' ? '문제 내용 (선택, 예: 댓글 창 닫힘)' : '내용 (선택)'} />}
      <div className="flex flex-wrap gap-1.5">{Object.entries(acts).map(([k, a]) => <button key={k} type="button" className={chip(f.action === k)} onClick={() => set({ action: k, closing: '' })}>{a.label}</button>)}</div>
      <input className={inp} value={f.note} onChange={(e) => set({ note: e.target.value })} placeholder="덧붙일 말 (선택)" />
      <div>
        <p className="text-[11px] font-bold text-zinc-500 mb-1">마무리 멘트 (필수 · 상황에 맞게 바뀌어요)</p>
        <div className="flex flex-col gap-1">{cur.closings.map((c) => <button key={c} type="button" className={`${chip(closing === c)} text-left font-medium`} onClick={() => set({ closing: c })}>{c}</button>)}</div>
      </div>
      <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer"><input type="checkbox" checked={f.late} onChange={(e) => set({ late: e.target.checked })} />답변이 늦어 죄송하다는 말 넣기 (선택)</label>
    </div>
  );
}

export function ActionModal({ isOpen, onClose, onSubmit, title = '상태 변경', kind = 'other' }: ActionModalProps) {
  const [status, setStatus] = useState<'approved' | 'rejected' | 'asking'>('approved');
  const [comment, setComment] = useState('');
  const [manual, setManual] = useState(false); // 직접 쓰기: 자동 작성 칸을 접음
  const [touched, setTouched] = useState(false); // 칸을 직접 고쳤으면 자동 작성이 덮어쓰지 않음
  const [bk, setBk] = useState(0);

  useBodyScrollLock(isOpen);
  // 열 때마다 처음 상태로 (자동 작성 켜짐 · 이전 글 지움)
  useEffect(() => { if (isOpen) { setManual(false); setTouched(false); setComment(''); setBk((k) => k + 1); } }, [isOpen, title]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <motion.div 
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[24px] p-6 max-w-md w-full max-h-[90vh] overflow-y-auto shadow-2xl relative"
      >
        <button onClick={onClose} className="absolute top-4 right-4 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200">
          <X className="w-5 h-5" />
        </button>
        <h2 className="text-xl font-bold text-zinc-900 dark:text-white mb-4">{title}</h2>
        
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-bold text-zinc-700 dark:text-zinc-300 mb-2">처리 상태</label>
            <div className="flex gap-2">
              <button
                onClick={() => setStatus('approved')}
                className={`flex-1 py-2 rounded-lg font-bold text-sm transition-colors ${status === 'approved' ? 'bg-green-100 text-green-700 border-2 border-green-500' : 'bg-zinc-100 text-zinc-500 border-2 border-transparent hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-400'}`}
              >
                승인
              </button>
              <button
                onClick={() => setStatus('rejected')}
                className={`flex-1 py-2 rounded-lg font-bold text-sm transition-colors ${status === 'rejected' ? 'bg-red-100 text-red-700 border-2 border-red-500' : 'bg-zinc-100 text-zinc-500 border-2 border-transparent hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-400'}`}
              >
                거절
              </button>
              <button
                onClick={() => setStatus('asking')}
                className={`flex-1 py-2 rounded-lg font-bold text-sm transition-colors ${status === 'asking' ? 'bg-sky-100 text-sky-700 border-2 border-sky-500' : 'bg-zinc-100 text-zinc-500 border-2 border-transparent hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-400'}`}
              >
                재질문
              </button>
            </div>
          </div>
          
          <div className="flex gap-1.5">
            <button type="button" onClick={() => setManual(false)} className={chip(!manual)}>자동 작성</button>
            <button type="button" onClick={() => setManual(true)} className={chip(manual)}>직접 쓰기</button>
          </div>
          {!manual && (
            <>
              {touched && <button type="button" onClick={() => { setTouched(false); setBk((k) => k + 1); }} className="text-xs font-bold text-purple-600 underline cursor-pointer">직접 고친 내용이 있어요 · 자동 작성으로 다시 채우기</button>}
              <ReplyBuilder key={`${title}${kind}${bk}`} kind={kind} onFill={(t, s) => { if (touched) return; setComment(t); if (s) setStatus(s); }} />
            </>
          )}
          <div>
            <label className="block text-sm font-bold text-zinc-700 dark:text-zinc-300 mb-2">{status === 'asking' ? '되물을 내용 (보낸 사람이 답할 수 있어요)' : '코멘트 / 사유'}</label>
            <textarea
              value={comment}
              onChange={(e) => { setComment(e.target.value); setTouched(true); }}
              placeholder={status === 'asking' ? '예: 어느 영상인지, 맞는 링크가 무엇인지 알려 주세요.' : '제안자에게 보낼 피드백 코멘트를 작성해주세요.'}
              className="w-full p-3 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 focus:outline-none focus:ring-2 focus:ring-purple-500 resize-none h-28 text-sm text-zinc-900 dark:text-zinc-100"
            />
          </div>

          {/* 미리보기: 받는 사람의 '내 의견 내역'과 푸시 알림에 보이는 모습 */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3 space-y-2.5 bg-zinc-50/60 dark:bg-zinc-950/40">
            <p className="text-xs font-bold text-zinc-500">미리보기 · 받는 사람에게 이렇게 보여요</p>
            <div className="flex items-start gap-2 rounded-lg bg-zinc-900 text-white p-2.5">
              <span className="w-7 h-7 rounded-lg bg-purple-600 shrink-0 flex items-center justify-center text-[11px] font-black">우</span>
              <div className="min-w-0">
                <p className="text-xs font-bold">{status === 'asking' ? '보내 주신 의견에 질문이 왔어요' : '보내 주신 의견에 답변이 왔어요'}</p>
                <p className="text-xs text-zinc-300 line-clamp-2 whitespace-pre-line">{comment.trim().slice(0, 120) || '(내용 없음)'}</p>
              </div>
            </div>
            <div className="rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3">
              <div className="flex items-center gap-1.5 mb-1.5">
                <span className={`px-1.5 py-0.5 rounded text-[11px] font-bold ${status === 'approved' ? 'bg-green-500/10 text-green-600' : status === 'rejected' ? 'bg-zinc-500/10 text-zinc-500' : 'bg-sky-500/10 text-sky-600'}`}>{STATUS_LABEL[status]}</span>
                <span className="text-[11px] text-zinc-400 truncate">{title}</span>
              </div>
              <p className="text-sm text-zinc-800 dark:text-zinc-100 whitespace-pre-line break-words">{comment.trim() || '(내용 없음)'}</p>
              {status === 'asking' && <p className="mt-2 text-xs font-bold text-purple-600">↳ 답변 입력칸이 함께 열려요</p>}
            </div>
          </div>
          
          <button
            onClick={() => { onSubmit(status, comment); onClose(); setComment(''); }}
            className="w-full py-3 rounded-xl font-bold text-white bg-purple-600 hover:bg-purple-700 transition-colors"
          >
            {status === 'asking' ? '재질문 보내기' : '처리 완료 및 알림 발송'}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
