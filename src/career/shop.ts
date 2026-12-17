/** CP06 · Loja do batalhão (GDD §05). Puro.
 *  Duas economias: equipamento, treinamento, viatura e apoio usam o ORÇAMENTO DA UOE (PR, pontos de recursos);
 *  roupas civis, personalização e a casa usam o SALDO PESSOAL (R$ fictícios). Itens dependem da patente. */
export type Currency = 'PR' | 'R$';
export type ShopCat = 'equipamento' | 'treinamento' | 'viatura' | 'apoio' | 'roupa' | 'personalizacao' | 'casa';
export interface ShopItem { id: string; name: string; desc: string; cat: ShopCat; currency: Currency; price: number; rank: number; consumable?: boolean; }
export const SHOP: ShopItem[] = [
  { id: 'kit_extra', name: 'Kit médico extra', desc: 'Capacidade de kits médicos 2 → 3', cat: 'equipamento', currency: 'PR', price: 20, rank: 0 },
  { id: 'treino_tiro', name: 'Treinamento de tiro', desc: 'Dispersão das armas −15%', cat: 'treinamento', currency: 'PR', price: 20, rank: 0 },
  { id: 'pneus', name: 'Viatura: pneus reforçados', desc: 'Aderência +15%', cat: 'viatura', currency: 'PR', price: 40, rank: 0 },
  { id: 'manutencao', name: 'Manutenção da viatura', desc: 'Repara a viatura (zera avarias)', cat: 'viatura', currency: 'PR', price: 10, rank: 0, consumable: true },
  { id: 'm12', name: 'M12 Tática (espingarda cal. 12)', desc: 'Libera a espingarda no armário (8 chumbos, CQB)', cat: 'equipamento', currency: 'PR', price: 30, rank: 0 },
  { id: 'sm7', name: 'SM-7 Carcará (submetralhadora)', desc: 'Libera a submetralhadora no armário', cat: 'equipamento', currency: 'PR', price: 40, rank: 1 },
  { id: 'colete_pesado', name: 'Colete pesado', desc: 'Libera o colete de proteção 100 no armário', cat: 'equipamento', currency: 'PR', price: 50, rank: 1 },
  { id: 'motor', name: 'Viatura: motor preparado', desc: 'Velocidade máxima +10% e aceleração +12%', cat: 'viatura', currency: 'PR', price: 40, rank: 1 },
  { id: 'gl_extra', name: 'Granada de luz extra', desc: 'Capacidade de granadas 2 → 3', cat: 'equipamento', currency: 'PR', price: 30, rank: 2 },
  { id: 'atendimento', name: 'Equipe: perfil Atendimento', desc: 'Libera o perfil de socorro da equipe', cat: 'apoio', currency: 'PR', price: 50, rank: 2 },
  { id: 'blindagem_v', name: 'Viatura: blindagem leve', desc: 'Dano de tiro na viatura −40%', cat: 'viatura', currency: 'PR', price: 40, rank: 2 },
  { id: 'civil_casual', name: 'Roupa civil: camiseta e jeans', desc: 'Guarda-roupa da residência (folga)', cat: 'roupa', currency: 'R$', price: 80, rank: 0 },
  { id: 'civil_social', name: 'Roupa civil: camisa social', desc: 'Guarda-roupa da residência (folga)', cat: 'roupa', currency: 'R$', price: 80, rank: 0 },
  { id: 'civil_esporte', name: 'Roupa civil: agasalho esportivo', desc: 'Guarda-roupa da residência (folga)', cat: 'roupa', currency: 'R$', price: 80, rank: 0 },
  { id: 'luvas_coyote', name: 'Personalização: luvas coyote', desc: 'Cosmético (sem vantagem)', cat: 'personalizacao', currency: 'R$', price: 150, rank: 0 },
  { id: 'farda_noturna', name: 'Personalização: farda azul-noite', desc: 'Cosmético (sem vantagem)', cat: 'personalizacao', currency: 'R$', price: 150, rank: 1 },
  { id: 'mobilia', name: 'Casa: sofá e TV', desc: 'Mobília nova no apartamento', cat: 'casa', currency: 'R$', price: 600, rank: 0 },
  { id: 'casa_melhor', name: 'Casa: apartamento reformado', desc: 'Reforma completa (piso, pintura, cortinas)', cat: 'casa', currency: 'R$', price: 25000, rank: 3 },
];
export const ITEM: Record<string, ShopItem> = Object.fromEntries(SHOP.map((i) => [i.id, i]));
export const CAT_LABEL: Record<ShopCat, string> = { equipamento: 'Equipamento', treinamento: 'Treinamento', viatura: 'Viatura', apoio: 'Apoio', roupa: 'Roupa civil', personalizacao: 'Personalização', casa: 'Casa' };
export const OUTFITS: { id: string; name: string; sleeve: number; civil: boolean }[] = [
  { id: 'farda', name: 'Farda da UOE (em serviço)', sleeve: 0x2c4550, civil: false },
  { id: 'farda_noturna', name: 'Farda azul-noite (em serviço)', sleeve: 0x1c2a44, civil: false },
  { id: 'civil_casual', name: 'Camiseta e jeans (folga)', sleeve: 0x8a3b32, civil: true },
  { id: 'civil_social', name: 'Camisa social (folga)', sleeve: 0xc9cfd6, civil: true },
  { id: 'civil_esporte', name: 'Agasalho esportivo (folga)', sleeve: 0x2f6b3a, civil: true },
];
