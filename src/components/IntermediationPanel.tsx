import React, { useMemo, useState } from 'react';
import { AlertTriangle, Bell, CheckCircle2, ClipboardList, FileText, MessageSquare, Star, XCircle } from 'lucide-react';
import type { CommissionCharge, ProfessionalProfile, RequestStatus, ServiceRequest } from '../types';
import { formatBRL, marginFromClientPrice } from '../lib/margin';

interface Props {
  requests: ServiceRequest[];
  professionals: ProfessionalProfile[];
  charges: CommissionCharge[];
  onSelectQuote?: (requestId: string, quoteId: string) => void;
  onProviderConfirmation?: (requestId: string, c: 'confirmado' | 'recusado' | 'sem_resposta') => void;
  onMarkReminded?: (requestId: string, who: 'prestador' | 'cliente') => void;
  onUpdateStatus?: (requestId: string, status: RequestStatus) => void;
}

const COLUMNS: { key: string; label: string; statuses: RequestStatus[] }[] = [
  { key: 'novo', label: 'Novo / aguardando orçamentos', statuses: ['pendente_orcamento', 'aguardando_orcamentos'] },
  { key: 'orcamento', label: 'Orçamento enviado', statuses: ['orcamento_recebido'] },
  { key: 'agendado', label: 'Aprovado / agendado', statuses: ['aprovado', 'agendado'] },
  { key: 'confirmado', label: 'Confirmado (véspera)', statuses: ['confirmado'] },
  { key: 'execucao', label: 'Em execução', statuses: ['em_execucao'] },
  { key: 'concluido', label: 'Concluído / avaliado', statuses: ['concluido', 'avaliado'] },
];

const waLink = (phone: string, text: string) => {
  const digits = (phone || '').replace(/\D/g, '');
  const full = digits.startsWith('55') ? digits : `55${digits}`;
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
};

const isTomorrowOrPast = (dateStr?: string) => {
  if (!dateStr) return false;
  const d = new Date(dateStr.replace(' ', 'T'));
  if (isNaN(d.getTime())) return false;
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(23, 59, 59, 999);
  return d <= tomorrow;
};

export const IntermediationPanel: React.FC<Props> = ({ requests, professionals, charges, onSelectQuote, onProviderConfirmation, onMarkReminded, onUpdateStatus }) => {
  const [openId, setOpenId] = useState<string | null>(null);

  const alerts = useMemo(() => {
    const list: { id: string; text: string }[] = [];
    requests.forEach(r => {
      if (['pendente_orcamento', 'aguardando_orcamentos'].includes(r.status) && !(r.quotes || []).length)
        list.push({ id: r.id, text: `#${r.id} ${r.serviceTitle}: sem nenhuma proposta de prestador ainda.` });
      if (['aprovado', 'agendado'].includes(r.status) && isTomorrowOrPast(r.scheduledDate) && r.providerConfirmation !== 'confirmado')
        list.push({ id: r.id, text: `#${r.id} ${r.serviceTitle}: prestador ainda NÃO confirmou presença (serviço ${r.scheduledDate || ''}).` });
    });
    charges.filter(c => c.status === 'pendente' && new Date(c.dueDate) < new Date())
      .forEach(c => list.push({ id: c.id, text: `Margem vencida: ${c.professionalName} deve ${formatBRL(c.commissionValue)} (pedido ${c.requestId}).` }));
    return list;
  }, [requests, charges]);

  const profOf = (r: ServiceRequest) => professionals.find(p => p.id === r.assignedProfessionalId || p.fullName === r.assignedProfessional);
  const eligibleCount = (r: ServiceRequest) => professionals.filter(p => p.status === 'aprovado' && (r.serviceId === 'outros_servicos' || p.categories.includes(r.serviceId))).length;

  return (
    <div className="space-y-5">
      <div className="bg-[#082140] text-white rounded-3xl p-5 border border-amber-500/40">
        <h3 className="font-black text-lg flex items-center gap-2"><ClipboardList className="w-5 h-5 text-amber-400" /> Intermediação SM Express — margem de 20%</h3>
        <p className="text-xs text-slate-300 mt-1">
          Prestador informa quanto quer receber; cliente paga esse valor × 1,20 (ex.: R$ 250 → R$ 300, SM fica com R$ 50).
          Contato direto não é liberado: orçamento, ordem de serviço e lembretes passam pela SM.
          Lembretes de véspera são links prontos de WhatsApp nesta fase (envio manual em 1 toque, registrado no histórico).
        </p>
      </div>

      {alerts.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-1">
          <p className="font-black text-amber-900 text-sm flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> Alertas ({alerts.length})</p>
          {alerts.map((a, i) => <p key={i} className="text-xs text-amber-900">• {a.text}</p>)}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {COLUMNS.map(col => {
          const items = requests.filter(r => col.statuses.includes(r.status));
          return (
            <div key={col.key} className="bg-white rounded-3xl border border-slate-200 p-4 space-y-3">
              <p className="font-black text-sm text-slate-900">{col.label} <span className="text-amber-600">({items.length})</span></p>
              {items.length === 0 && <p className="text-xs text-slate-400">Nenhum pedido aqui.</p>}
              {items.map(r => {
                const prof = profOf(r);
                const charge = charges.find(c => c.requestId === r.id);
                const open = openId === r.id;
                const reminderTextProf = `Olá, ${r.assignedProfessional || 'prestador'}! Aqui é a SM Express. Você confirma presença amanhã (${r.scheduledDate || ''}) no serviço ${r.serviceTitle} (pedido #${r.id})? Responda SIM ou NÃO, por favor.`;
                const reminderTextClient = `Olá, ${r.clientName}! Aqui é a SM Express. Lembrando do seu serviço ${r.serviceTitle} agendado para ${r.scheduledDate || ''}. Qualquer dúvida, fale com a gente por aqui.`;
                return (
                  <div key={r.id} className="border border-slate-200 rounded-2xl p-3 space-y-2 text-xs">
                    <button className="w-full text-left" onClick={() => setOpenId(open ? null : r.id)}>
                      <span className="font-black text-slate-900">#{r.id} · {r.serviceTitle}</span>
                      <span className="block text-slate-500">{r.clientName} · {r.neighborhood}, {r.city} · desejado: {r.desiredDate}</span>
                      <span className="block text-slate-500">
                        Prestadores aprovados da categoria: {eligibleCount(r)} · Propostas: {(r.quotes || []).length}
                        {r.quotedPrice ? ` · Cliente: ${formatBRL(r.quotedPrice)}` : ''}
                        {r.providerAmount ? ` · Prestador: ${formatBRL(r.providerAmount)} · Margem: ${formatBRL(r.marginAmount ?? marginFromClientPrice(r.quotedPrice || 0))}` : ''}
                      </span>
                      {charge && <span className="block font-bold text-amber-700">Margem {formatBRL(charge.commissionValue)} — {charge.status === 'pago' ? 'paga' : `pendente, vence ${new Date(charge.dueDate).toLocaleDateString('pt-BR')}`}</span>}
                    </button>

                    {open && (
                      <div className="space-y-3 pt-1">
                        {(r.quotes || []).length > 0 && (
                          <div className="space-y-2">
                            <p className="font-black text-slate-800">Propostas dos prestadores</p>
                            {[...(r.quotes || [])].sort((a, b) => a.clientPrice - b.clientPrice).map(q => {
                              const qp = professionals.find(p => p.id === q.professionalId);
                              return (
                                <div key={q.id} className={`rounded-xl border p-2.5 ${q.status === 'selecionada' ? 'border-emerald-400 bg-emerald-50' : 'border-slate-200'}`}>
                                  <p className="font-bold text-slate-900">{q.professionalName} {qp ? <span className="text-amber-600">★ {qp.rating?.toFixed(1)} · {qp.completedJobs} serviços · {qp.city}</span> : null}</p>
                                  <p className="text-slate-600">Prestador recebe {formatBRL(q.providerAmount)} · Cliente paga {formatBRL(q.clientPrice)} · Margem {formatBRL(q.marginAmount)}</p>
                                  <p className="text-slate-500">{q.availability ? `Disponibilidade: ${q.availability} · ` : ''}{q.estimatedHours || ''} {q.notes ? `· ${q.notes}` : ''}</p>
                                  {r.status !== 'orcamento_recebido' && q.status !== 'selecionada' ? null : (
                                    <button onClick={() => onSelectQuote?.(r.id, q.id)} className="mt-1.5 px-3 py-1.5 bg-[#082140] text-white font-bold rounded-lg">
                                      {q.status === 'selecionada' ? 'Proposta selecionada — reenviar orçamento' : 'Escolher esta e enviar orçamento ao cliente'}
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {r.workOrder && (
                          <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                            <p className="font-black text-slate-800 flex items-center gap-1"><FileText className="w-3.5 h-3.5" /> Ordem de serviço {r.workOrder.id}</p>
                            <p className="text-slate-600">{r.workOrder.professionalName} · {r.workOrder.scheduledDate || ''}<br />{r.workOrder.address}<br />Prestador recebe {formatBRL(r.workOrder.providerAmount)} · Cliente paga {formatBRL(r.workOrder.clientPrice)}</p>
                            {prof?.phone && (
                              <a className="inline-flex items-center gap-1 mt-1.5 px-3 py-1.5 bg-emerald-600 text-white font-bold rounded-lg" target="_blank" rel="noreferrer"
                                 href={waLink(prof.phone, `Olá, ${prof.fullName}! Ordem de serviço SM Express ${r.workOrder.id}: ${r.serviceTitle}, ${r.workOrder.scheduledDate || ''}, endereço: ${r.workOrder.address}. Você recebe ${formatBRL(r.workOrder.providerAmount)}. Dúvidas, fale com a SM por aqui.`)}>
                                <MessageSquare className="w-3.5 h-3.5" /> Enviar OS ao prestador
                              </a>
                            )}
                          </div>
                        )}

                        {['aprovado', 'agendado', 'confirmado'].includes(r.status) && (
                          <div className="space-y-2">
                            <p className="font-black text-slate-800 flex items-center gap-1"><Bell className="w-3.5 h-3.5" /> Lembrete de véspera</p>
                            <div className="flex flex-wrap gap-1.5">
                              {prof?.phone && (
                                <a className="px-3 py-1.5 bg-emerald-600 text-white font-bold rounded-lg" target="_blank" rel="noreferrer"
                                   href={waLink(prof.phone, reminderTextProf)} onClick={() => onMarkReminded?.(r.id, 'prestador')}>
                                  Lembrar prestador{r.providerRemindedAt ? ' (já enviado)' : ''}
                                </a>
                              )}
                              {r.clientPhone && (
                                <a className="px-3 py-1.5 bg-slate-800 text-white font-bold rounded-lg" target="_blank" rel="noreferrer"
                                   href={waLink(r.clientPhone, reminderTextClient)} onClick={() => onMarkReminded?.(r.id, 'cliente')}>
                                  Lembrar cliente{r.clientRemindedAt ? ' (já enviado)' : ''}
                                </a>
                              )}
                              <button onClick={() => onProviderConfirmation?.(r.id, 'confirmado')} className="px-3 py-1.5 bg-emerald-100 text-emerald-800 font-bold rounded-lg inline-flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> Prestador confirmou</button>
                              <button onClick={() => onProviderConfirmation?.(r.id, 'recusado')} className="px-3 py-1.5 bg-red-100 text-red-800 font-bold rounded-lg inline-flex items-center gap-1"><XCircle className="w-3.5 h-3.5" /> Não confirmou</button>
                            </div>
                            {r.providerConfirmation && <p className="text-slate-500">Confirmação: {r.providerConfirmation}{r.providerConfirmedAt ? ` em ${new Date(r.providerConfirmedAt).toLocaleString('pt-BR')}` : ''}</p>}
                          </div>
                        )}

                        <div className="flex flex-wrap gap-1.5">
                          {r.status === 'confirmado' && <button onClick={() => onUpdateStatus?.(r.id, 'em_execucao')} className="px-3 py-1.5 bg-amber-400 text-slate-950 font-bold rounded-lg">Iniciar execução</button>}
                          {r.status === 'em_execucao' && <button onClick={() => onUpdateStatus?.(r.id, 'concluido')} className="px-3 py-1.5 bg-emerald-600 text-white font-bold rounded-lg">Concluir serviço</button>}
                        </div>

                        {(r.history || []).length > 0 && (
                          <div>
                            <p className="font-black text-slate-800">Histórico</p>
                            {(r.history || []).map((h, i) => (
                              <p key={i} className="text-slate-500">{new Date(h.at).toLocaleString('pt-BR')} — {h.event}</p>
                            ))}
                          </div>
                        )}
                        <p className="text-slate-400 flex items-center gap-1"><Star className="w-3 h-3" /> Cliente vê só primeiro nome/avaliação do prestador; telefones não são trocados.</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
};
