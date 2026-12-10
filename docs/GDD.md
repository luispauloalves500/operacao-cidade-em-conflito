# OPERAÇÃO: CIDADE EM CONFLITO

**Game Design Document | v1.0 | 10/12/2026**  
*O crime não dorme. A cidade não pode esperar.*

Documento de concepção • Proposta de desenvolvimento • Todos os sistemas, valores e personagens são fictícios e planejados, não implementados.

## 01 — Visão e identidade

**Gênero:** ação policial, FPS tático e mundo aberto, com elementos de investigação e RPG. **Plataformas:** navegador desktop (WebGL2), Windows como opção futura; controle e teclado/mouse. **Modelo:** campanha solo e carreira livre offline; cooperativo opcional após a base estável. **Público:** adulto, com classificação indicativa a definir. **Motor proposto:** Three.js + TypeScript, build estático em GitHub Pages. **Duração-alvo:** 10–15 horas de campanha, mais ocorrências rejogáveis.

O jogador integra a Unidade de Operações Especiais (UOE) da cidade fictícia Santa Guanabara. Em vez de ascender no crime, constrói uma carreira policial e enfrenta uma rede de crime organizado e corrupção. A cidade é livre para explorar, a pé ou em veículos. O jogo prioriza ação FPS ágil, com decisões e consequências, sem exigir simulação policial burocrática.

Referências de experiência: GTA (liberdade e cidade), Tropa de Elite (tensão e atmosfera brasileira), Ready or Not (equipe e rendição), Battlefield (sensação do combate), L.A. Noire (investigação) e Far Cry (mundo reativo). Não utilizar nomes, personagens, áudios, mapas ou materiais protegidos dessas obras sem autorização.

**Pilares:** liberdade urbana; combate responsivo em primeira pessoa; equipe confiável; criminalidade dinâmica; evolução pessoal e institucional; consequências justas e legíveis. A proteção de civis, rendição e prisão têm valor próprio. A violência injustificada não é uma estratégia lucrativa.

**Loop principal:** receber ocorrência → selecionar equipamento e equipe → deslocar-se pela cidade → investigar ou intervir → resolver objetivos → registrar resultado → receber experiência e recursos → desbloquear novas oportunidades. Entre operações, explorar, descansar, comprar itens pessoais, treinar e acompanhar a central.

**Escopo:** a primeira versão será pequena e jogável, não uma cidade inteira vazia. Priorizar densidade e variedade em um bairro; expandir por setores após medir desempenho.

## 02 — Cidade e simulação do mundo

Santa Guanabara é uma cidade litorânea fictícia, com bairros de diferentes perfis socioeconômicos. O crime organizado opera em diversas regiões, sem associar automaticamente pobreza ou aparência a suspeição. O mundo final tem uma meta inicial de 4–6 km² jogáveis, ajustável após protótipo; MVP de aproximadamente 0,5 km². Conectar regiões por vias, pontes e transporte.

| Região | Identidade e conteúdo |
|---|---|
| Vila Esperança | Ruas estreitas, comércio local, moradores e missões comunitárias |
| Morro do Cruzeiro | Desníveis, escadarias, vielas, mirantes e residências |
| Centro | Bancos, prédios públicos, praças, trânsito e perseguições |
| Porto das Garças | Armazéns, contêineres, terminais e investigações de contrabando |
| Distrito Industrial | Galpões, oficinas, pátios e missões de busca |
| Jardim Imperial | Condomínios, escritórios e investigações financeiras |
| Orla de Santa Luzia | Praias, hotéis, turismo e eventos públicos |
| Serra Verde | Rodovias, mata, estradas secundárias e área rural |

Locais funcionais: batalhão (hub), central de inteligência, garagem, oficina, alojamento, área de treinamento, hospital, delegacia, lojas e residência. Interiores seletivos e modulares: casas, apartamentos, bancos, mercados, armazéns e escritórios. Evitar prometer que todos os edifícios são acessíveis. Portas acessíveis e bloqueadas devem ter indicação visual consistente.

Ciclo de 24 horas, chuva e neblina leves, iluminação de rua, fluxo de pedestres e trânsito variáveis por horário. Ciclo inicial de 60 minutos reais por dia virtual, configurável. Rotinas simplificadas: trabalho, compras, lazer, deslocamento e descanso. Eventos ambientais não devem transformar todo bairro em combate permanente.

Cada distrito persiste índices de criminalidade, confiança pública, influência de grupos e disponibilidade de serviços, em escala 0–100. Eventos surgem por peso, horário, condições, distância e limites de repetição. Ações bem resolvidas reduzem pressão criminal, enquanto incidentes não resolvidos podem elevá-la. Mudanças graduais, com limites e recuperação; nunca punir o jogador por simplesmente não estar em toda parte.

## 03 — Campanha, personagens e missões

Protagonista: Rafael Torres, operador recém-transferido à UOE, personalizável em aparência e voz quando possível. Capitã Helena Duarte: comandante que exige responsabilidade e resultados. Sargento Marcos Vidal: veterano e mentor. Investigadora Lívia Rocha: responsável por inteligência e provas. Agente Caio Nunes: parceiro de campo. Dr. André Meireles: promotor que articula a investigação. Antagonistas: Augusto Ferraz, empresário que financia uma rede criminosa; Dênis Moura, líder de uma organização rival; e um oficial corrupto cuja identidade será revelada pela campanha.

**Ato I — A cidade ferve:** (1) Primeiro turno, tutorial no batalhão; (2) Chamado de emergência, proteger moradores e resolver ocorrência; (3) Rastro de cargas, investigar desaparecimentos no porto; (4) Ruas em alerta, perseguição e prisão. **Ato II — A rede invisível:** (5) Testemunha-chave, escolta; (6) Armazém fantasma, localizar pessoas desaparecidas e provas; (7) O preço do silêncio, apurar corrupção interna; (8) Cidade dividida, proteger civis durante crise entre grupos. **Ato III — Linha de ruptura:** (9) Contas ocultas, seguir evidências financeiras; (10) Último depoimento, resgatar testemunha; (11) Operação Cidade em Conflito, resolver crise em múltiplos locais por objetivos de jogo; (12) Depois da sirene, julgamento narrativo, balanço da cidade e epílogo.

As escolhas afetam confiança, equipe, provas e finais: reconstrução institucional, vitória incompleta ou perda de credibilidade. A campanha não deve bloquear o progresso por uma ocorrência secundária. Permitir repetir capítulos sem sobrescrever o estado da carreira.

| Ocorrência | Objetivo e variação |
|---|---|
| Patrulhamento | Atender chamado, conversar, verificar situação |
| Perseguição | Acompanhar suspeito, evitar colisões e resolver fuga |
| Assalto | Proteger pessoas, obter rendição ou controlar ameaça |
| Pessoa desaparecida | Buscar pistas e localizar a pessoa |
| Mandado | Confirmar identidade, realizar prisão e registrar provas |
| Reféns | Proteger reféns e concluir resolução com equipe |
| Escolta | Conduzir testemunhas ou agentes a local seguro |
| Corrupção | Investigar documentos e depoimentos |
| Acidente | Sinalizar área e solicitar atendimento |

Gerador de missões: modelo de dados com pré-condições, local, participantes, objetivos, limites, estados e recompensas; seed reproduzível; validação de conectividade e dependências; cooldown de local/tipo. Estados: oferecida, aceita, ativa, resolvida, falha, cancelada. Prever objetivos alternativos e retorno seguro à exploração. Debriefing informa consequências, provas e desempenho.

## 04 — FPS, equipe e veículos

Movimento: andar, correr, agachar, saltar em obstáculos autorizados, subir escadas, interagir, mirar e recarregar. Câmera em primeira pessoa com FOV ajustável (75–105), sensibilidade, inversão, redução de balanço e alternância de mira. Colisão de cápsula, limites de degrau e controle previsível em rampas. Sem câmera atravessando parede. Interações contextualizadas por distância e linha de visão.

Combate: categorias fictícias de pistola, submetralhadora, carabina e equipamento menos letal; atributos de jogo de precisão, estabilidade, cadência, alcance, peso, capacidade e custo. Recuo legível, animações, efeitos de superfície, hit feedback, recarga e troca de equipamento. Balanceamento arcade-tático, sem reprodução de procedimentos reais. Modelo de saúde simplificado (100 HP), proteção (0–100), ferimentos com penalidades leves, assistência e retorno por checkpoint. Ajuste por dificuldade, sem inimigos artificialmente resistentes.

A prisão é uma interação contextual após rendição ou contenção válida. O jogo identifica claramente civis, suspeitos confirmados e ameaças por comportamento e informação, nunca por características pessoais. Comunicação, rendição, atendimento e coleta de provas têm retorno visual e pontuação. Não há recompensa por mortes indiscriminadas; ações contra civis geram sanções e podem encerrar a missão.

Equipe de até quatro integrantes (jogador + 3 bots): acompanhamento, espera, proteção de civis, assistência e interação com objetivos por menu radial. Estados de IA: seguir, aguardar, buscar caminho, apoiar, interagir, recuperar e incapacitado. Companheiros evitam bloquear portas, recuperam rotas inválidas e não ficam parados após concluir tarefa. O jogador escolhe perfis de apoio, investigação e atendimento. Sem necessidade de microgerenciar cada membro.

Veículos: viaturas, motocicletas, vans, utilitários, blindado fictício e carros civis autorizados. Condução prioritariamente em primeira pessoa, painel funcional, GPS, câmbio automático, sirene, luzes e dano simplificado. Câmera externa opcional apenas para acessibilidade/manobras. Trânsito segue faixas, cruzamentos e semáforos, reage à sirene sem desaparecer. Colisões têm consequência; permitir chamar apoio, guincho e recuperar veículo travado. Combustível opcional, não obrigatório no MVP.

Equipamento e personalização: uniforme, colete, capacete, rádio, lanterna, kit de atendimento, câmera corporal fictícia e ferramentas de interação. Limitar equipamento ao que a carreira desbloqueia; atributos compensatórios e cosméticos sem vantagem obrigatória.

## 05 — Carreira, economia e vida livre

Progressão por XP, reputação pública e avaliação institucional. Patentes fictícias, sem compromisso com hierarquia real: recruta (0 XP), operador (500), especialista (1.500), veterano (3.500), líder (7.000), comandante (12.000). Desbloqueios incluem missões, funções, equipe, equipamentos e opções de personalização. A patente depende também de capítulos e avaliações mínimas. Experiência não é dada por mortes isoladas.

Pontuação de operação (proposta): 30% objetivos, 30% proteção de civis, 20% provas válidas, 10% condição da equipe e 10% conduta. Sanções por dano injustificado, abandono de refém ou falsificação de prova; falhas graves podem invalidar a missão. Bônus por resolução pacífica quando viável. Registrar contexto, permitir revisão de erros e não penalizar eventos inevitáveis produzidos pela IA.

Economia de jogo em reais fictícios: saldo pessoal separado do orçamento da UOE. Valores iniciais para balanceamento, não salários reais. Pagamento por turno concluído (R$ 250), missão simples (R$ 100–200 em gratificação), missão complexa (R$ 300–600). Saldo inicial R$ 1.000. Exemplos de gastos: alimentação R$ 20, roupa civil R$ 80, personalização R$ 150, carro usado R$ 8.000, residência melhor R$ 25.000. Despesas de missão autorizadas usam orçamento institucional, não o dinheiro pessoal. Não recompensar apreensão como lucro privado nem impor grind para concluir a história.

Orçamento do batalhão: pontos de recursos (PR), distintos de dinheiro pessoal. Início com 100 PR; missões concedem 10–30 PR conforme avaliação. Usar em treinamento (20 PR), manutenção (10 PR), melhorias de garagem (40 PR) e desbloqueios de apoio (50 PR). Equipamento essencial gratuito para todas as missões obrigatórias.

Vida livre: casa, garagem, comércio, roupas civis, deslocamento particular, descanso, diálogo com personagens e treinamento. Alternância entre turno ativo e folga. Fora do turno, o jogador pode reportar emergências, sem obrigação de intervir. Operações especiais independentes e carreira após o final. Coop para até quatro jogadores é meta posterior, não dependência da campanha.

Sistema de corregedoria fictício: relatório, advertência, perda de confiança e suspensão conforme gravidade. Possibilidade de revisão narrativa e recuperação por treinamento. Ameaças e prisões não são minijogos de tortura; integridade e responsabilidade fazem parte da identidade do jogo.

## 06 — IA, interface, som e acessibilidade

IA civil: máquina de estados para rotinas, atenção, afastamento, busca de abrigo e retorno à rotina. Suspeitos: comportamento dependente de contexto, rendição, fuga ou confronto; percepção limitada, memória curta e reação justa. Não atribuir agressividade por raça, classe ou bairro. Companheiros com navegação, objetivos e prioridade de assistência; tráfego com grafo de faixas e rotas. IA de diretor seleciona ocorrências conforme distrito e dificuldade, com orçamento de agentes e cooldowns.

Navegação: grafo de ruas para carros e navmesh por setor para pedestres; conexões entre interiores e exteriores; filas de busca e cache de caminhos; recuperação de agentes presos. Frequência de atualização variável por distância e relevância. NPC distante é representado por estado simplificado, sem simulação física completa. Persistir entidades relevantes por ID estável.

HUD: minimapa/GPS no canto inferior esquerdo; objetivo recolhível no superior esquerdo; vida, proteção e munição discretas; estado dos companheiros; notificações de rádio; velocímetro, marcha e sirene quando dirigindo. Central de inteligência mostra mapa, ocorrências, confiança e informações investigativas sem revelar tudo automaticamente. Inventário e seleção radial. Menus: continuar, nova campanha, carreira, operações, opções e créditos. Pausa real no solo.

Arte: realismo estilizado brasileiro, arquitetura modular, letreiros fictícios em português, desgaste de superfícies, vegetação tropical e contraste entre dia/noite. Paleta de cinza, azul petróleo, âmbar e verde urbano. Evitar exagero de violência gráfica. Personagens GLB com rig compartilhado, animações idle, caminhada, corrida, interação, rendição e incapacitação; braços FPS separados para evitar deformações da câmera.

Áudio: rádio com legendas, sirenes, motores, passos por superfície, sons ambientes e trilha original dinâmica. Mixagem por prioridade; limite de vozes simultâneas; volumes independentes de efeitos, diálogo, música e ambiente. Não utilizar gravações de filmes ou músicas sem licença.

Acessibilidade: remapeamento, suporte a gamepad, zona morta, assistência de mira opcional, legendas configuráveis, sinais por ícone e texto (não só cor), redução de flashes e tremor, opções de dificuldade e tutorial reaproveitável. Oferecer opção de simplificar tarefas temporizadas sem afetar a história principal.

## 07 — Arquitetura, otimização e persistência

Three.js + TypeScript + Vite; arquivos ES modules, build estático com base relativa e caminhos validados em GitHub Pages. Separar módulos: core (loop, input, events), world (setores, streaming, clima), player (câmera, movimento), combat, AI, vehicles, missions, career, economy, UI, audio, save, assets e tests. Dados em JSON versionado; IDs estáveis; entidades desacopladas de renderização; eventos tipados. Física simplificada inicialmente, biblioteca dedicada só após medir necessidade.

Reuso planejado, condicionado à auditoria de compatibilidade e licenças: Guanabara: Mundo do Crime para malha urbana e módulos de cenário; Driver 2 Three.js para tráfego, veículos, GPS e interiores; Operação Spec Hero para FPS, armas fictícias, bots e animações; GameForge para ferramentas de edição. Não copiar projetos inteiros ou carregar recursos duplicados. Adaptar contratos de entrada, unidades, colisão, escala e formatos. Manter origem e licença dos recursos em manifestos.

Otimização: LOD por distância com histerese; streaming assíncrono por setores de 128–256 m (ajustar com benchmark); frustum culling; InstancedMesh para objetos repetidos; agrupamento estático por setor/material, não mapa inteiro; atlas e materiais reutilizados; texturas KTX2/Basis quando suportadas e fallback WebP; GLB com Meshopt/Draco quando vantajoso; mipmaps e anisotropia adaptativos; pool de objetos; sombras limitadas; luzes estáticas ou baked quando viável; partículas e áudio limitados; descarte explícito de recursos GPU; carregamento antecipado na direção de deslocamento sem travar a main thread.

| Métrica (alvo inicial, não medida) | Baixo / GTX 1050 |
|---|---|
| Resolução e FPS | 1080p, 30 FPS estáveis; 60 como meta adicional |
| Frame time | mediana ≤33,3 ms; p95 ≤45 ms |
| Draw calls visíveis | até 250, medir por cenário |
| Triângulos visíveis | até 350 mil, ajustar conforme GPU |
| Agentes próximos em IA completa | até 20; distantes simplificados |
| Texturas residentes (estimativa) | até 350 MiB |
| Memória de aba (alvo) | até 1,2 GB em sessão típica |
| Download inicial comprimido | até 25 MB, streaming posterior |

Perfis baixo/médio/alto: escala de resolução, distância de visão, sombras, densidade civil e efeitos. Não reduzir legibilidade de objetivos nem regras de IA ao baixar gráficos. Medir FPS, p95, draw calls, memória, tamanho de assets e travamentos em 3 percursos de 120 s (centro, condução, operação), com build e hardware registrados.

Save local via IndexedDB, com schemaVersion, migrações, slot manual, autosave após missão e backup anterior; exportar/importar JSON validado. Se falhar gravação, informar sem apagar backup. Guardar campanha, posição segura, XP, saldo, inventário, reputação, missões e índices territoriais. Não salvar em situação de morte iminente. Coop futuro: autoridade de sessão, sincronização, reconexão e testes próprios; não prometer rede estática sem infraestrutura adequada.

## 08 — Roadmap, critérios de aceitação e riscos

| Checkpoint | Entrega verificável |
|---|---|
| CP01 — Fundação | Build estático, menu, controles, câmera FPS, colisão, mapa de teste e benchmark |
| CP02 — Bairro piloto | Batalhão, ruas, trânsito básico, pedestres, viatura dirigível e GPS |
| CP03 — Combate e equipe | Equipamentos, feedback, rendição, prisão, três bots, recuperação de navegação |
| CP04 — Missões | Três modelos de ocorrência, relatório, provas, falha/reinício e geração com seed |
| CP05 — Carreira | XP, patentes, duas economias, loja, residência básica e save versionado |
| CP06 — Mundo dinâmico | Índices regionais, ciclo dia/noite, expansão de setores e streaming |
| CP07 — Campanha | 12 missões planejadas, diálogos, escolhas, finais e carreira pós-campanha |
| CP08 — Polimento | Animações, áudio, interface, acessibilidade, performance e regressões |
| CP09 — Expansão opcional | Coop, novos distritos, veículos e eventos após estabilidade |

**MVP (CP01–04):** um bairro funcional, batalhão, FPS, uma viatura, trânsito básico, equipe, três ocorrências (patrulhamento, perseguição e prisão), relatório e reinício. Jogável por 20–30 minutos. CP05–08 ampliam para a visão completa; não desenvolver tudo simultaneamente.

**Critérios de aprovação:** instalação e build limpos; sem erros fatais no console; jogo inicia em GitHub Pages sem MIME incorreto ou 404 de assets; controles teclado/gamepad; missão pode concluir ou falhar e reiniciar; equipe não fica permanentemente presa; veículo recuperável; save mantém estado após recarregar; download e frame time comparados ao checkpoint anterior. Testar navegadores Chrome/Edge/Firefox desktop, perfis gráficos, sessão de 30 minutos e reabertura. Testes unitários de economia, geração, estados e migração; smoke test automatizado com navegador; teste manual de movimentação e qualidade visual. Registrar evidências e regressões; corrigir bloqueadores antes de publicar.

Fluxo de entrega: branch de checkpoint → revisão → testes → documentação de alterações e benchmark → merge na main → GitHub Pages → teste de URL publicada. Manter tag de versão e rollback. Não afirmar que algo foi publicado ou testado sem evidência real.

Riscos e mitigação: escopo excessivo (bairro primeiro), IA cara (LOD de simulação), mapas vazios (densidade e eventos antes de expansão), recursos pesados (inventário, compressão, reuso), integração de código legado (adaptadores e testes), coop instável (adiar), estereótipos e violência gratuita (revisão narrativa e incentivos responsáveis). O GDD é vivo: metas numéricas, nomes, preços e escopo são hipóteses a ajustar em playtests.

**Próxima ação:** criar CP01, com estrutura modular, menu, personagem FPS, cenário de teste e build publicável. Antes de expandir, validar o desempenho e a sensação dos controles.
