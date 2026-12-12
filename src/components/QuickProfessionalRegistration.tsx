import React, { useState } from 'react';
import { X, Wrench, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import { ProfessionalProfile, ServiceCategory, ServiceDefinition } from '../types';
import type { SaveResult } from '../services/supabaseService';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  services: ServiceDefinition[];
  onQuickRegister: (prof: ProfessionalProfile) => Promise<SaveResult>;
  onCompleteLater: () => void; // abre o credenciamento completo (documentos)
}

/**
 * Cadastro CURTO de prestador (2026-12-12): nome, WhatsApp, serviço e cidade.
 * Sem foto/documento/assinatura nesta etapa — documentos são etapa posterior,
 * necessária para aprovação. Grava em professional_profiles como
 * 'pendente_aprovacao'. Erro de gravação é mostrado, nunca fingido sucesso.
 */
export const QuickProfessionalRegistration: React.FC<Props> = ({
  isOpen, onClose, services, onQuickRegister, onCompleteLater
}) => {
  const [fullName, setFullName] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [category, setCategory] = useState<ServiceCategory>('outros_servicos');
  const [city, setCity] = useState('Taubaté');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const digits = whatsapp.replace(/\D/g, '');
    if (fullName.trim().length < 3) { setError('Informe seu nome completo.'); return; }
    if (digits.length < 10) { setError('Informe um WhatsApp válido com DDD.'); return; }
    if (!city.trim()) { setError('Informe sua cidade.'); return; }

    const prof: ProfessionalProfile = {
      // ID determinístico pelo WhatsApp: reenviar atualiza o mesmo cadastro.
      id: `PRO-WPP-${digits}`,
      fullName: fullName.trim(),
      cpfCnpj: '',
      phone: whatsapp.trim(),
      email: '',
      city: city.trim(),
      state: 'SP',
      categories: [category],
      experienceYears: '1',
      hasVehicle: true,
      hasOwnTools: true,
      status: 'pendente_aprovacao',
      rating: 5.0,
      completedJobs: 0,
      createdAt: new Date().toISOString(),
      notes: 'Cadastro rápido pelo site — aguardando completar documentos para aprovação.',
      contractSigned: false,
      contractAgreedBoletoClause: false
    };

    setSaving(true);
    try {
      const result = await onQuickRegister(prof);
      if (result.ok) {
        setDone(true);
      } else {
        setError(`Não conseguimos gravar seu cadastro agora. ${result.error || ''} Confira sua internet e tente de novo — ou chame a SM Express no WhatsApp (12) 99160-1322.`);
      }
    } catch {
      setError('Não conseguimos gravar seu cadastro agora. Confira sua internet e tente de novo — ou chame a SM Express no WhatsApp (12) 99160-1322.');
    } finally {
      setSaving(false);
    }
  };

  const inputCls = 'w-full bg-white/10 border border-white/20 rounded-xl px-3.5 py-3 text-sm text-white placeholder-slate-400 focus:outline-none focus:border-amber-400';

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-3" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-3xl bg-[#082140] border border-amber-500/40 shadow-2xl text-white overflow-hidden">
        <div className="flex items-start justify-between p-5 pb-0">
          <div>
            <h2 className="text-lg font-black flex items-center gap-2">
              <Wrench className="w-5 h-5 text-amber-400" /> Sou prestador
            </h2>
            <p className="text-xs text-slate-300 mt-1">
              Cadastro rápido em 1 minuto para receber pedidos. Documentos você completa depois, para ser aprovado.
            </p>
          </div>
          <button onClick={onClose} aria-label="Fechar" className="text-slate-300 hover:text-white p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        {done ? (
          <div className="p-5 space-y-4 text-center">
            <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
            <p className="text-sm font-bold">Cadastro recebido, {fullName.trim().split(' ')[0]}!</p>
            <p className="text-xs text-slate-300">
              Seus dados já estão guardados na SM Express. Para ser aprovado e começar a receber
              pedidos, complete depois o credenciamento com foto e documento — ou aguarde nosso
              contato no seu WhatsApp.
            </p>
            <button
              onClick={() => { setDone(false); onCompleteLater(); }}
              className="w-full py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-sm uppercase tracking-wide"
            >
              Completar documentos agora
            </button>
            <button onClick={onClose} className="w-full py-2.5 rounded-xl border border-white/25 text-slate-200 font-bold text-sm">
              Fazer depois
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-3">
            <input className={inputCls} placeholder="Seu nome completo" value={fullName}
              onChange={e => setFullName(e.target.value)} autoComplete="name" />
            <input className={inputCls} placeholder="WhatsApp com DDD — ex.: (12) 99999-9999" value={whatsapp}
              onChange={e => setWhatsapp(e.target.value)} inputMode="tel" autoComplete="tel" />
            <select className={`${inputCls} [&>option]:text-slate-900`} value={category}
              onChange={e => setCategory(e.target.value as ServiceCategory)} aria-label="Serviço que você faz">
              {services.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
            <input className={inputCls} placeholder="Cidade onde atende" value={city}
              onChange={e => setCity(e.target.value)} autoComplete="address-level2" />

            {error && (
              <div className="flex gap-2 items-start rounded-xl bg-red-500/15 border border-red-400/40 px-3 py-2.5 text-xs text-red-200">
                <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button type="submit" disabled={saving}
              className="w-full py-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-slate-950 font-black text-sm uppercase tracking-wide flex items-center justify-center gap-2">
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {saving ? 'Gravando...' : 'Quero receber pedidos'}
            </button>
            <button type="button" onClick={onCompleteLater}
              className="w-full text-center text-xs text-slate-300 underline underline-offset-2 hover:text-amber-300">
              Já tenho cadastro / quero fazer o credenciamento completo
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
