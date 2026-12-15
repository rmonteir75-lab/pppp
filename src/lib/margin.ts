// Regra comercial aprovada por Rudson em 2026-12-13:
// margem de 20% SOBRE o valor do prestador.
// Prestador recebe R$ 250 -> cliente paga R$ 300 -> SM Express fica com R$ 50.
export const MARGIN_PERCENT = 20;
export const MARGIN_FACTOR = 1.2;

export const clientPriceFromProvider = (providerAmount: number): number =>
  Math.round(providerAmount * MARGIN_FACTOR * 100) / 100;

export const marginFromProvider = (providerAmount: number): number =>
  Math.round(providerAmount * (MARGIN_PERCENT / 100) * 100) / 100;

// Quando só se conhece o preço final do cliente (pedidos antigos):
export const providerAmountFromClient = (clientPrice: number): number =>
  Math.round((clientPrice / MARGIN_FACTOR) * 100) / 100;

export const marginFromClientPrice = (clientPrice: number): number =>
  Math.round((clientPrice - providerAmountFromClient(clientPrice)) * 100) / 100;

export const formatBRL = (value?: number | null): string =>
  `R$ ${(value || 0).toFixed(2).replace('.', ',')}`;

// deploy retrigger 2026-12-14
