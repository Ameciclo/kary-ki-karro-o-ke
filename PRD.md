# PRD — Ki-Karro-Okê Web

**Versão:** 1.1 (escopo consolidado para implementação)  
**Data:** 07/12/2026  
**Projeto:** Ameciclo / Ki-Karro-Okê  
**Base técnica:** fork de [Kary](https://github.com/calico32/kary), GPL-3.0  
**Referência histórica:** [Ki-Karro-Okê Karaoke Editor](https://github.com/Ameciclo/ki-karro-oke-karaoke-editor)  
**Princípio:** local-first, server-optional; a pessoa cria a paródia, o software cuida da preparação técnica.

## 1. Visão e objetivo

Construir uma plataforma livre para produzir karaokês convencionais e de paródias, com ênfase na autoria humana de letras sobre bicicleta, mobilidade urbana e outros temas. A aplicação deve reduzir a necessidade de saber editar áudio, separar vocais, marcar tempos e renderizar vídeos. O caminho principal deve ser buscar ou importar uma música, escrever a paródia, revisar o encaixe e exportar um karaokê.

A plataforma deve funcionar no navegador sem cadastro e sem backend obrigatório. Processamento intensivo pode ser delegado, por escolha explícita, a um serviço instalado na própria máquina ou a um servidor remoto. Hospedar a interface na internet não implica enviar áudio para o servidor. Busca de materiais e primeiro download dos modelos exigem conexão; edição e processamento devem funcionar offline quando os recursos necessários estiverem disponíveis.

### Objetivos de produto

- Tornar a autoria da paródia o centro da experiência, sem exigir conhecimentos técnicos prévios.
- Automatizar obtenção de letras autorizadas, preparação de faixas, alinhamento e transferência temporal sempre que possível.
- Oferecer diagnóstico textual de sílabas por verso e apoio ao encaixe, sem exigir marcação silábica nem confundir estimativas com medições.
- Aproveitar a interface, o modelo de projeto, o editor e os renderizadores do Kary, evitando reescrita desnecessária.
- Garantir controle humano, possibilidade de corrigir tudo e exportação reproduzível.
- Disponibilizar todos os recursos essenciais sem API paga, GPU dedicada ou conta obrigatória.

### Não objetivos iniciais

Não implementar sincronização por sílaba (manual ou automática), timestamps de fonemas/sílabas nem renderização de destaque silábico. Não desenvolver um DAW completo, um serviço de streaming, uma IA que escreva a paródia por padrão, clonagem de voz, um catálogo público de músicas protegidas ou um gerador de vídeo generativo. Não exigir paridade imediata com todos os formatos legados do editor C++.

## 2. Experiência e fluxo principal

A página inicial oferece: **Criar paródia** (ação principal), Criar karaokê convencional, Abrir projeto, Biblioteca. Um assistente permite importar materiais, começar a escrever imediatamente e acompanhar tarefas em segundo plano. Nenhuma etapa deve bloquear a escrita quando puder ser executada em paralelo. O modo avançado permite abrir diretamente o editor.

```mermaid
flowchart TD
  A[Novo projeto] --> B[Identificar música e versão]
  B --> C[Buscar ou importar áudio]
  B --> D[Buscar ou importar letra original]
  B --> E{Tipo de karaokê}
  E -->|Paródia| F[Escrever ou colar paródia]
  E -->|Convencional| G[Manter letra original]
  C --> H{Materiais disponíveis}
  H -->|Original apenas| I[Separar voz e instrumental]
  H -->|Original e base pronta| J[Usar base e alinhar versões]
  H -->|Base apenas| K[Buscar referência vocal ou letra sincronizada]
  H -->|Base e tempos válidos| L[Reutilizar materiais]
  D --> M{Letra e tempos disponíveis?}
  M -->|Tempos adequados| N[Importar e validar tempos]
  M -->|Letra sem tempos| O[Alinhamento forçado ou Whisper e correção]
  M -->|Sem letra| P[Whisper e revisão]
  I --> O
  J --> O
  K --> Q[Referência vocal ou voz guia ou marcação manual]
  Q --> O
  L --> N
  P --> N
  O --> N
  N --> R[Letra original sincronizada]
  R --> S[Transferir tempos para a paródia]
  F --> S
  S --> T[Revisar encaixe e delta de sílabas por linha]
  G --> U[Editor Kary ampliado]
  R --> U
  T --> U
  U --> R1[Copiar e deslocar trechos repetidos quando necessário]
  R1 --> V[Revisar mixer e timeline]
  V --> W[Estilizar e opcionalmente animar]
  W --> X[Exportar vídeo, letras e projeto]
```

O diagrama é conceitual: o orquestrador deve pular etapas desnecessárias e respeitar dependências, sem executar automaticamente todos os caminhos. Uma base instrumental sozinha não contém evidência suficiente para identificar os instantes em que palavras são cantadas. Nesse caso, utilizar referência vocal, tempos existentes compatíveis, voz-guia ou edição manual.

## 3. Interface e mudanças no Kary

O README do Kary documenta edição por linha e palavra, comandos de estrutura de letra, diagnósticos, timeline, calibração de áudio, estilo, prévia, armazenamento OPFS, projeto `.kary` compactado, exportação web e renderizador Rust. O suporte por palavra parte da separação por espaços. A estrutura interna dos componentes precisa ser auditada no fork antes de nomear arquivos ou alterar interfaces.

| Área                                  | Decisão                                                                                                       |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Layout e motor de letras              | Preservar níveis de linha e palavra; acrescentar mapeamento entre letras sem alterar a granularidade temporal |
| Editor de texto e comandos existentes | Preservar compatibilidade; acrescentar editor de paródia lado a lado                                          |
| Timeline e transporte                 | Ampliar para múltiplas faixas, formas de onda, loop, seleção e ajustes finos                                  |
| Prévia e estilos                      | Preservar e acrescentar presets da Ameciclo                                                                   |
| Player e exportação                   | Adaptar para relógio comum, mixer de monitoramento e mixer de exportação                                      |
| Projetos e OPFS                       | Ampliar esquema, migração e biblioteca de materiais reutilizáveis                                             |
| Renderizador web e Rust               | Preservar; garantir paridade de tempos, áudio e estilo com as novas funcionalidades                           |
| Aquisição de conteúdo e IA            | Novos módulos independentes do editor                                                                         |
| Animações                             | Novo módulo de fundo procedural, fase final                                                                   |

### Layout proposto

- Cabeçalho: título, estado de salvamento, tarefas de IA, configurações, exportar.
- Painel de escrita: original à esquerda, paródia à direita; contador textual estimado de sílabas, diferenças, alertas por verso e indicação de repetições, ações de reproduzir e repetir trecho. Modo simplificado pode esconder a original.
- Prévia: karaokê em tempo real, seleção de estilo, tela cheia, alternância entre letra original e paródia.
- Timeline: original, instrumental, vocal original, voz-guia (quando houver), letras por linha ou palavra. Faixas ausentes ficam ocultas. Zoom, scroll, playhead, seleção, atalhos, loop, velocidade, offsets, arrastar limites de linhas/palavras, copiar e colar trechos sincronizados com deslocamento.
- Painel de tarefas: progresso, estimativa, modelo, modo de execução, cancelar, tentar novamente, diagnóstico.

## 4. Requisitos funcionais

### RF-01 — Projetos e biblioteca (P0)

Criar, renomear, duplicar, abrir, excluir, salvar automaticamente e exportar/importar projetos. Manter originais imutáveis, versões de letra e histórico de alterações com desfazer/refazer. Identificar arquivos por hash para reaproveitar stems, transcrição, alinhamento e características musicais entre várias paródias da mesma gravação. Cache deve incluir versão do modelo e parâmetros. Permitir limpar cache e ver ocupação de disco.

### RF-02 — Aquisição de áudio (P0)

Importar arquivos locais MP3, WAV, FLAC, M4A e áudio de vídeo quando o formato puder ser decodificado. Identificar título, artista, álbum, duração e versão. Aceitar original com voz, base pronta, voz isolada e combinações. Busca de fontes por título/artista com links e metadados; integração automática apenas com arquivos/APIs que autorizem a obtenção. YouTube e outros serviços podem servir como descoberta e referência, sem contornar restrições ou baixar conteúdo sem autorização. Tratar CORS, formatos, links inválidos e ausência de arquivo com alternativa manual. Importação de URL opcional e restrita a fontes autorizadas; serviço remoto deve bloquear SSRF, destinos privados e downloads excessivos.

### RF-03 — Obtenção de letras (P0)

LRCLIB como primeiro provedor: buscar título/artista/duração, exibir candidatos com versão, origem, duração e granularidade dos tempos. Importar texto simples, LRC por linha e marcações por palavra quando disponíveis. Outros provedores (Letras.mus.br, Vagalume, Genius, Google como descoberta) via adaptadores e permissões; não assumir API pública nem direito de copiar. Permitir colar texto, importar TXT/LRC/SRT/ASS (formatos avançados incrementais) e transcrever áudio. Guardar URL, ID da fonte, data, créditos conhecidos, versão e licença/permissão quando informada. Usuário confirma correspondência à gravação. Créditos não substituem autorização de uso.

### RF-04 — Separação vocal (P0)

Usar MDX-Net via ONNX Runtime Web como candidato inicial (web-audio-separation); comparar Voc_FT e KARA 2, que pode preservar backing vocals. Oferecer HTDemucs como alternativa posterior, especialmente no serviço nativo. Processar em blocos com overlap, preservar taxa/duração e alinhamento de stems; armazenar original, voz e instrumental. Não sobrescrever arquivos originais. Permitir ouvir resultados, refazer com outro modelo e importar stems externos. Se base pronta existir, não obrigar separação; voz isolada pode ser útil apenas para alinhamento. Registrar modelo, versão, parâmetros e origem. Verificar licenças dos pesos, CORS e suporte real dos runtimes antes de distribuir.

### RF-05 — Transcrição e alinhamento de letra conhecida (P0/P1)

- Sem letra: Whisper multilíngue Tiny/Base/Small com Transformers.js, preferindo Base inicialmente; Web Worker; áudio mono 16 kHz; marcações por palavra.
- Letra conhecida: preservar integralmente o texto informado; no MVP, alinhar a transcrição temporizada à letra por programação dinâmica monotônica (normalização de texto, repetições, similaridade e âncoras). Interpolar lacunas sem cruzar pausas importantes e marcar tempos inferidos. Prompt do Whisper é contexto, não garantia de transcrição literal.
- Evolução P1: alinhamento acústico forçado (CTC com modelo português ONNX ou implementação equivalente; Stable-ts no serviço Python). Testar com canto real. Os resultados acústicos devem ser convertidos apenas em tempos de linha ou palavra. Não implementar subdivisão temporal por sílaba.
- Importação de tempos existentes: validar versão e duração, usar como âncoras; não assumir que toda LRC contém tempos por palavra.
- Repetições, coros, trechos falados, interjeições e versos ausentes devem ser apresentados como casos de revisão, sem inventar confiança probabilística não calibrada.
- Cada linha ou palavra temporizada possui método/proveniência: importado, acústico, transcrição, interpolado, copiado, manual. Derivar tempos de linha das palavras que pertencem a ela quando existirem, sem preencher lacunas automaticamente como se fossem observadas. Não sobrescrever tempos revisados sem confirmação. Permitir refazer apenas trecho selecionado.

### RF-06 — Alinhamento entre gravações (P1)

Quando a base pronta for de outra versão, comparar original/instrumental por correlação (mesma gravação), batidas, chroma e DTW com restrições. Criar mapa monotônico de tempos de referência para a base; permitir âncoras manuais. Indicar diferenças estruturais (intro, ponte, refrão extra, corte, andamento, tonalidade), recusar transferência automática em regiões sem correspondência. Para mesma gravação, preservar identidade temporal. Candidatos: Essentia.js ou DSP equivalente no navegador; Librosa no serviço. Verificar licença e custo de distribuição das dependências.

### RF-07 — Escrita e diagnóstico de paródia (P0)

A autoria é humana. Permitir escrever no editor, colar uma paródia escrita fora dele, inclusive transcrita de papel, ou importar TXT. Mostrar original e paródia lado a lado, por linha e estrofe. Identificar refrões, repetições, versos omitidos e linhas sem correspondência; permitir expandir refrões abreviados, duplicar linhas, reordenar, dividir/juntar versos e corrigir associações manualmente. Nunca inventar ou reescrever versos sem ação do usuário. Mostrar todas as ocorrências efetivamente cantadas, ainda que a letra da fonte use indicações como “refrão 2x”. O usuário confirma a estrutura.

**Contagem silábica é apenas diagnóstico de texto, não sincronização.** Para português brasileiro, implementar um módulo leve e local em TypeScript: separação silábica baseada em regras de vogais, ditongos, hiatos, encontros consonantais e exceções, com identificação de tonicidade quando viável. Avaliar biblioteca existente e licença antes de implementar; hifenização tipográfica não deve ser tratada automaticamente como silabificação linguística exata. Preservar grafia e pontuação. Permitir corrigir divisões/contagens por linha, indicar junção de vogais (elisão/sinalefa) e ajustar a estimativa de sílabas cantadas manualmente, sem atribuir qualquer tempo a elas. Não usar LLM nem modelo acústico para essa contagem no MVP.

Mostrar a contagem gramatical estimada da linha original e da paródia, e o delta = paródia − original (positivo: mais sílabas; negativo: menos; zero: mesma contagem). Exemplo: 8 → 10 (+2). Se houver ajuste de interpretação, mostrar separadamente a estimativa cantada e sua origem. Métrica poética até a última tônica, elisões, prolongamentos e melismas podem ser tratados como refinamentos opcionais; não há garantia de que a divisão linguística reflita o canto. A mesma contagem não garante encaixe; diferenças entre palavras de uma mesma linha podem se compensar. Não exigir igualdade de sílabas por palavra nem por linha.

Diagnósticos não bloqueantes: diferença de contagem, linha ausente, repetição não preenchida, associação ambígua, e, quando disponível, duração do verso e densidade aproximada. Não atribuir nota de cantabilidade ou precisão acústica não medida. Recalcular ao digitar; oferecer reprodução e loop da linha para testar na prática. Permitir esconder diagnósticos e abrir editor simples.

### RF-08 — Transferência temporal e voz-guia (P0/P1)

**Modo por linha (padrão para paródias):** associar cada verso original a um verso da paródia, copiar os limites temporais da linha inteira, independentemente da quantidade de palavras e sílabas. Se só houver início de linha, preservar essa granularidade; fim inferido da próxima linha ou da duração disponível deve ser identificado como tal. Em linhas divididas/juntadas ou sem correspondência, solicitar ajuste manual. Alterar texto sem alterar os tempos da linha. Permitir aplicar a paródia ao projeto sem destruir os tempos da letra original.

**Modo por palavra (opcional):** preservar as marcações originais quando o texto é o mesmo. Para paródias, não copiar tempos palavra a palavra pela simples posição: a quantidade, divisão e duração das palavras podem variar mesmo quando o verso tem igual métrica. Oferecer correspondência manual, aproveitamento de âncoras e uma distribuição preliminar opcional dentro de cada linha, marcada como estimativa; não prometer precisão. Se a correspondência for incerta, manter a linha sincronizada e deixar palavras sem tempo até revisão; permitir trabalhar por linha sem completar marcações por palavra. Confirmar como o Kary representa esses estados e se aceita mistura de granularidades; caso não aceite, manter modo de linha por projeto/versão e oferecer conversão explícita não destrutiva.

Voz-guia (P1): gravar a pessoa cantando a paródia sobre o instrumental, preferencialmente com fones; calibrar latência, registrar offset e regravar trechos. Alinhar a letra conhecida à voz-guia e produzir tempos por linha ou palavra, nunca por sílaba. Não incluir a guia no vídeo final sem escolha explícita. Ao usar uma base de outra gravação, aplicar o mapa temporal validado (RF-06) antes de reutilizar tempos. Não sobrescrever tempos manuais/revisados automaticamente.

### RF-09 — Mixer e timeline multifaixa (P0)

Um relógio mestre (Web Audio / AudioContext ou mecanismo compatível com o Kary) controla todas as faixas. Implementar volume, mudo, solo, offsets por faixa, pan opcional, loop, seek e reprodução sincronizada. Alterações de velocidade devem manter sincronismo e informar limitações de preservação de tonalidade. Evitar duplicar sinal: presets silenciam a original quando stems estão ativos. Formas de onda geradas em resolução reduzida, cacheadas e virtualizadas. Opcional: espectrograma em fase posterior. Separar mix de monitoramento de mix de exportação; padrão de exportação = instrumental somente, sem voz original/guia. Prévia do mix final e aviso de clipping. Controle de atraso de áudio/calibração existente do Kary deve ser preservado.

### RF-10 — Edição temporal e renderização (P0)

Preservar os dois modos do Kary: linha e palavra. Permitir marcação manual, atalhos existentes, arrastar início/fim, deslocar grupos, dividir/juntar linhas, zoom e desfazer/refazer. Tempos ordenados, não negativos e dentro da faixa mestre; evitar sobreposição não intencional, respeitando comandos/layout do Kary. Preservar espaços, pontuação, fontes, destaque progressivo, slots, lotes e quebras. Prévia e exportação devem usar a mesma lógica de layout e tempo. Não criar um terceiro modo silábico.

### RF-11 — Exportação e apresentação (P0/P1)

Aproveitar exportador web e renderizador Rust existente. Exportar vídeo 1080p inicialmente; 720p/vertical são melhorias opcionais após validar suporte. Selecionar áudio final, letra original/paródia, qualidade, fundo e créditos. MP4 ou WebM conforme encoder efetivamente suportado; declarar formatos disponíveis. Exportar projeto `.kary` versionado com mídia e metadados, e LRC por linha como interoperabilidade básica. LRC estendido/SRT/ASS em fases seguintes, com aviso de perda de granularidade quando aplicável. Modo apresentação em tela cheia sem renderização prévia. Exportação local por padrão; estimar espaço e mostrar progresso, cancelamento e erros. Não requerer upload para exportar.

### RF-12 — Fundos e animações procedurais (P2, última etapa)

Começar com poucos presets 2D leves em SVG/Canvas: catraca da Ameciclo girando, coração pulsando, bicicleta/rodas em movimento, elementos geométricos, paisagem urbana simples e fundo estático. O movimento pode acompanhar o progresso da linha/palavra destacada e, opcionalmente, batidas, BPM ou intensidade do áudio, sem análise musical pesada obrigatória. Oferecer variações de cor, velocidade, escala, opacidade, posição, camada e seed persistida. Sem IA generativa ou downloads obrigatórios de vídeo.

Gerador de composições opcional na mesma fase: importar SVGs próprios, substituir objetos de um preset (bicicleta, logo, coração, cenário), definir animações simples (rotação, pulsação, deslocamento, repetição/parallax), pré-visualizar e salvar como template reutilizável. Não construir editor vetorial completo. Sanitizar SVGs importados, proibindo scripts, eventos, referências externas e conteúdo ativo; preferir processamento isolado ou rasterização segura quando necessário. Permitir também imagem/fundo local.

Renderizar com `renderAt(time, seed, features, settings)` determinístico; sem depender do relógio real. Garantir área segura, contraste, legibilidade, opção de reduzir movimento e ausência de flashes rápidos. Prévia e exportação devem corresponder; validar integração com renderizador web/Rust ou pré-renderização local. Preservar exportação simples mesmo sem animações.

### RF-12A — Assistente de prompts para imagens externas (P2)

Gerar localmente, por template textual editável, um prompt inspirado no título, tema e resumo da paródia informado pelo usuário. Campos opcionais: cenário, elementos, estilo (ilustração vetorial, serigrafia etc.), paleta, proporção do vídeo, área livre para letras e restrições. Ação “Copiar prompt”; abrir ferramenta externa apenas por ação voluntária. Não gerar imagens internamente, não exigir API/LLM, não enviar automaticamente a letra nem áudio a terceiros. O usuário pode importar a imagem resultante como fundo.

Preset Ameciclo: representar diversidade de pessoas (tons de pele, idades, gêneros e corpos) de maneira natural, sem estereótipos; bicicletas e mobilidade cotidiana; não incluir capacetes por padrão, salvo quando o tema ou escolha do usuário pedir; evitar textos gerados na imagem e manter espaço de contraste para as letras. Todas as preferências editáveis. Exemplo de template: “Crie uma ilustração 16:9 inspirada em [tema da paródia], com [elementos], [estilo/paleta]. Mostre pessoas diversas se deslocando de bicicleta, sem capacete por padrão, com espaço visual livre para sobrepor letras de karaokê. Não escreva palavras na imagem.”

### RF-13 — Progresso, estimativas e execução (P0)

Exibir etapa atual, modelo, download, tamanho, tempo transcorrido e estimativa restante como intervalo. Antes de medir, usar estimativas iniciais conservadoras por classe de dispositivo. Depois, calcular a taxa de processamento observada (segundos de relógio / segundos de áudio) com média móvel e recalcular ETA; para render, usar frames restantes / fps observado. Distinguir download de processamento. Quando tarefa não oferece progresso confiável, mostrar fase indeterminada e tempo decorrido, sem porcentagens falsas. Permitir cancelar, liberar sessões/memória, repetir somente etapas falhas, trocar modelos e reaproveitar cache. Mostrar local/remoto antes de iniciar, pedindo autorização explícita para envio de mídia.

### RF-14 — Reutilizar trechos sincronizados (P0)

Selecionar uma ou várias linhas (refrão, estrofe ou qualquer trecho) na timeline ou editor; copiar texto e tempos relativos de linha e, se presentes, de palavra. Colar a partir do playhead, em um destino escolhido ou informando deslocamento em ms/segundos. Oferecer também “Aplicar tempos a trecho existente” para a repetição já escrita, sem duplicar texto nem sobrescrever paródia diferente sem confirmação. Preservar marcações e estilo pertinentes, gerar IDs novos na duplicação e manter original intacto. Permitir arrastar/deslocar a seleção completa e ajustar depois.

Regra: para um trecho cuja âncora original é `t0`, cada início/fim `t` recebe `t' = t + (destino - t0)`. Exemplo: trecho inicia em 00:30 e dura 8 s; colar em 01:15 desloca todos os tempos em +45 s, mantendo durações e intervalos. Em modo de palavra, preservar limites relativos das palavras quando o texto coincide; se o texto do destino for diferente, oferecer transferência por linha ou revisão. Validar limites da música, conflitos/overlaps, ordem e correspondência textual; nunca apagar trechos existentes silenciosamente. Uma operação de desfazer deve reverter a colagem completa.

A repetição real pode ter variação de andamento, pausa ou interpretação: colagem é uma hipótese de encaixe, não alinhamento acústico garantido. Permitir ouvir em loop e ajustar em bloco. Detecção automática de refrões/repetições e sugestões de pontos de destino são melhorias P1/P2, não requisito do MVP.

### RF-15 — Procedência e uso responsável de materiais (P0)

Exibir fonte, URL quando disponível, versão, autoria/créditos, licença/permissão declarada (próprio, autorizado, domínio público, licença aberta, desconhecido) e finalidade pretendida. Diferenciar a composição/letra, a gravação original, a base instrumental e a imagem de fundo: permissões podem ser diferentes. Aviso breve na busca/importação, na primeira separação de áudio e na exportação, com link para informações detalhadas; evitar modais repetitivos. Não presumir autorização pela mera disponibilidade online, pela ausência de lucro ou pela separação vocal. Preferir arquivos próprios, fontes autorizadas e materiais com licenças compatíveis. Busca/link de descoberta não implica direito de baixar. Não contornar restrições de acesso/download, não disponibilizar catálogo público de arquivos de terceiros e não enviar mídia a servidor sem escolha explícita.

**Contexto brasileiro (orientação geral, não parecer jurídico):** Lei 9.610/1998, art. 47, admite paródias e paráfrases desde que não sejam efetivas reproduções da obra original nem a desacreditem. Isso não constitui autorização geral para copiar fonogramas, extrair instrumentais, distribuir letras integrais ou publicar vídeos de karaokê. O art. 29 prevê autorização para modalidades como reprodução e inclusão em produção audiovisual, ressalvadas exceções legais; o art. 46 prevê limitações específicas, inclusive pequenos trechos para uso privado e execução musical familiar ou exclusivamente didática em estabelecimentos de ensino sem intuito de lucro. Direitos sobre fonogramas e interpretações também devem ser considerados (arts. 89–93). Uso gratuito ou ativista, por si só, não elimina exigências. A execução pública, inclusive em eventos gratuitos, pode exigir licenciamento; orientar consulta ao titular e ao ECAD conforme o caso, especialmente antes de eventos/publicação.

Texto sugerido: “Verifique se você pode usar a letra, a gravação e a base escolhidas. A legislação brasileira admite paródias em determinadas condições, mas não libera automaticamente gravações e vídeos. A ausência de lucro não é autorização geral. Consulte a fonte, as licenças e as condições de uso, principalmente antes de publicar ou apresentar publicamente.” Registrar confirmação de ciência quando apropriado, sem declarar que ela comprova titularidade ou regularidade. Não bloquear o editor manual apenas por licença desconhecida; não automatizar obtenção quando a fonte não autoriza. Créditos exportáveis, sem alegar que substituem licenciamento.

Referência oficial: [Lei 9.610/1998 — texto atualizado na Câmara dos Deputados](https://www2.camara.leg.br/legin/fed/lei/1998/lei-9610-19-fevereiro-1998-365399-normaatualizada-pl.html).

## 5. Arquitetura técnica

```mermaid
flowchart TB
  UI[SvelteKit / Kary ampliado] --> Domain[Modelo de projeto e pipeline]
  Domain --> Store[OPFS / IndexedDB]
  Domain --> Sources[Adaptadores de fontes autorizadas]
  Domain --> Jobs[Orquestrador de tarefas]
  Jobs --> Browser[BrowserEngine - Workers WebGPU WASM]
  Jobs --> Local[ServiceEngine - localhost]
  Jobs --> Remote[ServiceEngine - servidor remoto opt-in]
  Browser --> B1[ONNX Runtime / Transformers.js / DSP]
  Local --> P[FastAPI + Python + FFmpeg]
  Remote --> P
  Domain --> Edit[Player multifaixa / letras / preview]
  Edit --> Render[Exportador Kary Web ou Rust]
  Edit --> Anim[Animação procedural opcional]
  Anim --> Render
```

### Estratégia local-first

1. **Navegador:** padrão, hospedável estaticamente em Cloudflare Pages/Vercel ou equivalente. Modelos sob demanda, cache via mecanismos do runtime/Cache API/OPFS conforme suporte. WebGPU preferido quando realmente disponível; WASM fallback. Separação e ASR em workers quando a API/runtime permitir; execução sequencial para controlar memória. Navegadores atuais de desktop primeiro; Linux/Windows/macOS, com verificação real de capacidades. PWA/offline após cache, quando viável. WebGPU e APIs de mídia exigem contexto seguro; WASM multithread pode exigir isolamento de origem (COOP/COEP), validar impacto em fontes externas.
2. **Servidor local:** `ki-karro-oke-server` — serviço opcional em Python/FastAPI com Docker Compose, perfis `cpu` e `gpu`, instalação modular de serviços e modelos, API documentada (OpenAPI). Uma **única implementação** rodando em três contextos: máquina do usuário (localhost), máquina compartilhada (ex.: computador da Ameciclo) e servidor remoto — a diferença é só URL + token. Modelos pesados (separação, ASR, alinhamento) vivem no servidor, nunca no navegador. Serviço local restrito ao loopback por padrão, CORS por lista de origens, token de sessão e validação contra acessos de páginas maliciosas. O editor nunca depende do servidor: tudo que não exige ML continua 100% local.
3. **Servidor remoto:** mesmo serviço, com autenticação, TLS, quotas, tamanho máximo, fila/concurrency, timeout, isolamento de jobs, armazenamento temporário e exclusão configurável. Upload explícito, sem telemetria de conteúdo por padrão. Nunca colocar chaves de APIs privadas no frontend.

### Contrato sugerido (adaptar ao código real)

```ts
type EngineKind = 'browser' | 'local-service' | 'remote-service'
type JobKind = 'separate' | 'transcribe' | 'align' | 'map-versions' | 'analyze-music' | 'render'
type JobState = 'queued' | 'downloading' | 'running' | 'completed' | 'failed' | 'cancelled'
type JobProgress = {
	id: string
	kind: JobKind
	state: JobState
	stage: string
	fraction?: number
	elapsedMs: number
	etaRangeMs?: [number, number]
	errorCode?: string
}
interface ProcessingEngine {
	capabilities(): Promise<EngineCapabilities>
	start(job: JobRequest): Promise<string>
	progress(jobId: string): AsyncIterable<JobProgress>
	cancel(jobId: string): Promise<void>
	result(jobId: string): Promise<JobResult>
}
```

`EngineCapabilities`, `JobRequest` e `JobResult` são contratos a especificar na fase 0, não tipos existentes no Kary. Serviço opcional pode expor `GET /capabilities`, `POST /jobs`, `GET /jobs/:id`, SSE de eventos, `DELETE /jobs/:id` e obtenção de resultados. IDs de assets referenciam armazenamento; não enviar PCM integral em JSON. Transferir buffers entre workers e usar assets/chunks para evitar cópias excessivas.

O cliente concreto (`src/lib/kary/services/`) já segue esse contrato: `GET /capabilities` (descoberta de serviços, modelos, tamanho de download e RAM estimada), `POST /jobs` (multipart: serviço, modelo, params JSON, arquivo e **hash SHA-256** — o servidor reutiliza resultados por hash, evitando reprocessamento), `GET /jobs` / `GET /jobs/:id` (fila, progresso, ETA), `DELETE /jobs/:id` (cancelar) e `GET /jobs/:id/files/:nome` (resultados). O registro de servidores (URL + token, múltiplos, teste de conexão, servidor padrão global e por serviço) persiste em localStorage; instruções de instalação com comandos copiáveis ficam na aba **Serviços** do editor. O navegador nunca precisa de permissões especiais do SO — quem sobe o servidor é a pessoa, via Docker.

### Bibliotecas escolhidas (pesquisa de licenças/hardware)

| Serviço                     | Biblioteca                                                                             | Licença   | Notas de implantação                                                                                                                                                                                                                        |
| --------------------------- | -------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Separação vocal             | [python-audio-separator](https://github.com/nomadkaraoke/python-audio-separator) (UVR) | MIT       | MDX-Net = rápido/leve (ONNX); MelBand RoFormer Karaoke = melhor qualidade (pesado); Demucs opcional. Crédito ao UVR obrigatório pela licença                                                                                                |
| Transcrição                 | [faster-whisper](https://github.com/SYSTRAN/faster-whisper) (CTranslate2)              | MIT       | `small` roda em CPU (~1,5GB RAM); `medium`/`large-v3-turbo` em GPU com int8; PT-BR priorizado; sem FFmpeg de sistema (PyAV)                                                                                                                 |
| Alinhamento forçado         | [stable-ts](https://github.com/jianfch/stable-ts)                                      | MIT       | `align()` com `original_split=True` preserva a estrutura de linhas do usuário e devolve probabilidade por palavra (base das marcas de baixa confiança). **Risco:** projeto em pausa de manutenção — pinar versão; plano B: WhisperX (BSD-2) |
| Alinhamento entre gravações | librosa (chroma) + correlação + DTW                                                    | ISC       | mapa de âncoras entre gravações distintas                                                                                                                                                                                                   |
| Baixar música/áudio         | yt-dlp (serviço `download`)                                                            | Unlicense | plugin tenta o navegador direto (fontes com CORS, ex. Archive.org/MP3) e cai para o servidor quando a fonte bloqueia; reuso por hash da URL; aviso de fontes autorizadas                                                                    |
| Ferramentas complementares  | FFmpeg, Rubber Band (CLI, GPL — subprocesso)                                           | —         | ruído, tom, andamento, normalização — fase posterior                                                                                                                                                                                        |

O alinhamento calculado entra no projeto pela mesma `applyLyrics` dos plugins (uma entrada de desfazer) e passa a valer igual para prévia e exportação. Sincronia por linha é o padrão; por palavra, opcional; **silábica, nunca**. Trechos de baixa confiança são destacados para revisão manual — nada substitui a sincronia sem confirmação.

### Renderizadores WebCodecs × Rust

A camada de animação procedural existe hoje apenas no `ProgramRenderer` (JS). O renderizador nativo (`native-renderer/`) não desserializa `BgLayerDef::animation` — exportar via daemon Rust com fundo animado falha. Curto prazo: detectar e avisar, recomendando o export WebCodecs; médio prazo: portar os pintores (a matemática em `render/backgrounds/` é Canvas puro e mapeia direto para tiny-skia).

### Sistema de plugins

Plugins internos são módulos TypeScript registrados em `src/lib/kary/plugins/registry.ts` e exibidos na aba **Plugins** do editor. Cada plugin declara um manifesto (`id`, `name`, `description`, `category`, `version`), campos de formulário opcionais, entrada de arquivo opcional e uma função `run(params, ctx, file)`. `ctx` expõe o projeto, a letra ativa, a duração da mídia e ações de alto nível (`applyLyrics`, `setActiveLyrics`, `notify`), de modo que alterações passem pelas mesmas funções de atualização da UI e entrem no desfazer/refazer.

O primeiro plugin implementado foi **Importar letra de arquivo** (`.txt`/`.lrc`, incluindo tempos de linha e de palavra), seguido do **Exportar letra/sincronia** (`.lrc` por linha, `.lrc` enhanced com tempos por palavra e `.txt`; baixa o arquivo pelo navegador e usa a versão ativa, com cabeçalho `[ti:]`/`[ar:]`/`[by:]`/`[length:]`), do **Detectar BPM** (análise local do áudio carregado: envelope de ataques + comb filter com prior log-normal em torno de 120 BPM; lista candidatos com âncora da primeira batida forte e aplica no grid de batidas — o usuário confirma, é estimativa) e do **Fundo animado (animated-backgrounds)** (templates procedurais reativos). Prioridades vigentes: plugins de **processamento musical e IA via `ki-karro-oke-server`** (infra de conexão, separação vocal, alinhamento forçado, transcrição), assistente de paródias e geração de imagens. Busca de metadados em serviços públicos segue adiada; sobreposição de frases/backvocals e refinamento espectral da reatividade foram deliberadamente adiados. Plugins de rede devem declarar claramente o que enviam e funcionar apenas sob ação explícita.

### Modo paródia e versão ativa

As ferramentas de paródia ficam atrás de um **Modo paródia** (persistido em `AppSettings.parodyMode`), mantendo o "Kary normal" para quem só quer sincronizar uma letra. No modo paródia, a barra **Modo paródia / Versão ativa (Original | Paródia)** aparece sob as abas do editor e unifica o que antes estava duplicado entre Sincronia e Letras: a versão ativa é a usada na sincronia, na prévia e na exportação, e a sincronia por linha é compartilhada entre as duas versões. A cor de destaque acompanha a versão ativa — céu (sky) para a original e rosa (pink) para a paródia — na aba Sincronia, nas caixas de frase da timeline e no rótulo da faixa de sincronia. O título da paródia (`metadata.parodyTitle`, serializado como `meta parody-title`) aparece no painel de configurações e no título da aba do navegador enquanto o modo estiver ativo.

LRC importado normalmente traz apenas tempos de início. A ferramenta **Preencher fins** (aba Sincronia) dá a cada linha sem fim explícito um fim derivado do início da próxima linha (ou da duração da mídia, para a última), ignorando inícios sobrepostos para não gerar durações nulas; é uma única entrada do desfazer/refazer. **Criar espaço** desloca rigidamente tudo que começa a partir do playhead (linhas, textos, contagens, bordas fixadas de interlúdio) para abrir — ou, com valor negativo, fechar — um vão entre duas frases, útil ao inserir um verso ou pausa extra na paródia. Forced-alignment (Stable-ts/CTC) permanece planejado como plugin posterior (fase 4).

O diagnóstico por linha do modo paródia vive **dentro do editor de letras**: o gutter da coluna da paródia mostra, ao lado do número da linha, o delta de sílabas em relação à original (`+2`, `-1`; linhas equilibradas ficam limpas), e uma única barra de resumo acima dos editores concentra totais de linhas, sílabas e o delta geral — sem tabela duplicada. A exibição tem um toggle ("Diferença silábica") e fica em âmbar.

### Assistente de paródias e geração de imagens

O assistente de escrita terá **três modos independentes**: copiar prompt para IA externa (funciona sem nenhuma API), LLM local via Ollama, e APIs externas configuradas pelo usuário (OpenAI/Gemini/Claude/OpenRouter). Ações contextuais sobre palavra, linha, estrofe ou paródia completa: rimas, completar trechos, versos alternativos, aumentar/reduzir sílabas preservando a métrica aproximada, humor/criatividade/clareza, repetições esquecidas, títulos. Os prompts consideram letra original, paródia, tema, seleção e contagem silábica. **Nunca substituir automaticamente** a letra do usuário — sugestões para aceitar, editar ou descartar.

Geração de recursos visuais segue o mesmo tripé: prompt copiável, servidor de imagens (ex.: ComfyUI) e API externa com credenciais do usuário. Alvos: fundos, cenários para animações, elementos SVG personalizados (bicicletas, personagens, catracas, corações), com prompts que consideram tema, identidade visual e legibilidade. A identidade ciclística da Ameciclo pede diversidade racial, corporal, etária e de gênero, bicicletas como transporte cotidiano e **ausência de capacetes por padrão**, salvo contexto que justifique. SVGs gerados são **sanitizados** antes de importar e compatíveis com o sistema de animações procedurais.

### Requisitos gerais dos plugins de IA

Editor independente de qualquer serviço; sem assinatura ou API paga obrigatória; nenhum download de modelo sem escolha explícita (com tamanho e RAM estimada informados); modelos selecionáveis conforme o hardware; estimativa de tempo pelo desempenho observado; fila sequencial para não sobrecarregar a máquina; credenciais e arquivos protegidos (CORS, token, HTTPS no cenário remoto); nenhum arquivo enviado sem autorização explícita; limpeza automática de temporários; avisos de direitos autorais preservados; compatibilidade com projetos antigos; cobertura de testes mantida e ampliada.

**Ordem vigente:** (1) validação visual do existente; (2) infraestrutura de conexão e descoberta de serviços no editor; (3) servidor básico Python/FastAPI/Docker; (4) separação vocal; (5) alinhamento forçado; (6) transcrição; (7) assistente com prompts copiáveis; (8) Ollama e APIs externas; (9) alinhamento entre gravações; (10) imagens/SVG; (11) ferramentas complementares de áudio.

Ferramentas de sincronia na aba Sincronia, todas undoáveis: **Preencher fins** (fim derivado do início da próxima linha), **Criar espaço** (desloca rigidamente tudo a partir do playhead; valor negativo fecha), **Distribuir** (alinhamento aproximado por âncoras: com o trecho selecionado e as duas pontas marcadas com X, espalha as linhas intermediárias proporcionalmente às sílabas — estimativa textual, ajuste fino manual depois), **Recortar linhas** (depois de quebrar linhas com Enter no editor de letras, recorta os tempos pelas novas quebras usando os tempos por palavra como âncoras: cada linha nova ganha início/fim das suas palavras — essencial após transcrição, que vem com segmentos longos por pausa do cantor) e **Expandir Nx** no editor de letras (converte `[Refrão 2x]`/`(2x)` em linhas separadas, uma ocorrência por vez, para sincronizar cada repetição; os novos versos ficam sem tempo até copiar/colar a sincronia).

### Animação de fundo

Camada de fundo `animation` (aba Mídia → "Animação" ou plugin **Fundo animado (animated-backgrounds)**) com dez temas procedurais em Canvas 2D: cinco ambientes (aurora, ondas, partículas, estrelas, bolhas) e cinco templates compostos — **Cidade** (bicicleta pedalando entre prédios em parallax), **Natureza** (bicicleta cruzando paisagens), **Catracas** (padrões geométricos girando travados na batida), **Corações** (pulsando com a música) e **Abstrato ciclístico** (anel, correntes e engrenagens). Cada template aceita SVG personalizado como elemento principal (rasterizado no export para paridade), paleta de duas cores, quantidade, tamanho, velocidade, opacidade, intensidade visual e um véu de legibilidade (contraste) sobre o fundo.

Movimentos reutilizáveis (rotação, pulsação, oscilação, deslocamento, repetição e parallax) e elementos desenháveis vivem em módulos próprios (`render/backgrounds/`), compostos por template; adicionar novo template/elemento/movimento não toca o núcleo do editor. A reatividade é determinística: BPM/âncora e inícios de linha são assados na compilação; intensidade, graves e agudos vêm de features de áudio pré-computadas uma vez por arquivo (RMS por janela), anexadas ao programa na prévia e no export — sem analisador ao vivo, o vídeo sai idêntico à prévia. Seed controla as variações ("Variação" na Mídia ou rodar o plugin de novo); mesma seed = mesmos quadros. Tudo local, sem IA generativa nem rede. Serializada em KDL como `animation { theme color1 color2 speed seed count scale intensity dim svg-ref }`.

### Modelo conceitual de dados

| Entidade        | Campos mínimos                                                                                                                                                                |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project         | id, schemaVersion, título, artista, tipo, assets, versões de letra, masterTrackId, estilo, mix de revisão/exportação, animationSettings, modo temporal (linha/palavra), datas |
| AudioAsset      | id, hash, papel (original/instrumental/vocal/guide), codec, sampleRate, canais, duração, origem, offsetMs, modelVersion, armazenamento                                        |
| LyricsVersion   | id, tipo (original/parody), texto, seções, versos, fonte, idioma, revisão                                                                                                     |
| LyricUnit       | id, texto, tipo (linha/palavra), parentId, startMs/endMs opcionais, origem temporal, reviewState, locked                                                                      |
| VerseMapping    | ids de versos originais e paródia, âncoras, diagnóstico, revisão                                                                                                              |
| VerseDiagnostic | id da linha, contagem textual estimada, ajustes manuais, delta, origem; sem timestamps silábicos                                                                              |
| TimingClipboard | âncora, unidades de linha/palavra com tempos relativos, texto e metadados de origem                                                                                           |
| TimeMap         | asset de origem/destino, pares de âncoras, regiões não mapeadas, método                                                                                                       |
| Job             | id, tipo, engine, modelo/versão, parâmetros, estado, progresso, outputs, falha                                                                                                |
| Source          | provedor, URL, identificador, data, créditos, licença/permissão declarada, finalidade pretendida quando informada                                                             |

Tempos inteiros em milissegundos no domínio; conversões para segundos/amostras na fronteira do motor. Usar IDs estáveis, assets imutáveis e migração compatível com projetos Kary existentes. Backups devem ser portáteis; sem referências obrigatórias a URLs temporárias.

## 6. Máquina, modelos e estimativas

Números abaixo são faixas preliminares para planejamento, não benchmarks. Medir com versões/modelos reais antes de publicá-los como garantia. Downloads dependem de quantização e arquivos auxiliares.

| Modelo candidato | Download aproximado | Uso                                             |
| ---------------- | ------------------: | ----------------------------------------------- |
| MDX KARA 2       |               30 MB | alternativa leve, pode preservar backing vocals |
| MDX Voc FT       |               67 MB | separador inicial                               |
| Whisper Tiny q8  |            40–60 MB | teste rápido                                    |
| Whisper Base q8  |           75–100 MB | padrão inicial                                  |
| Whisper Small q8 |          250–350 MB | alternativa mais pesada                         |
| CTC português    |             a medir | alinhamento forçado opcional                    |

Combinação inicial estimada de 140–170 MB de pesos; runtime e demais arquivos podem acrescentar tamanho relevante. Memória de execução é maior que download. Não carregar todos os modelos simultaneamente.

| Perfil              | Configuração indicativa                     | Uso esperado                                                          |
| ------------------- | ------------------------------------------- | --------------------------------------------------------------------- |
| Limitado            | 4 GB RAM / CPU antiga                       | edição manual; modelos leves sob teste, risco de memória              |
| Mínimo de teste     | 8 GB / 4 threads                            | processamento sequencial, sem garantia de velocidade                  |
| Recomendado inicial | 16 GB / i5 ou Ryzen 5 relativamente recente | edição e IA local; GPU integrada se compatível                        |
| Avançado            | 16–32 GB / GPU dedicada 6–12 GB VRAM        | processamento nativo mais rápido, sujeito a suporte                   |
| Servidor            | 8 vCPU/16 GB ou GPU adequada                | fila com 1 job intensivo por vez inicialmente; medir antes de ampliar |

Estimativa para áudio de 4 minutos, modelos compactos e uma única tarefa por vez:

| Etapa                                                   |      CPU intermediária |                  GPU dedicada compatível |
| ------------------------------------------------------- | ---------------------: | ---------------------------------------: |
| Separação vocal                                         |               2–10 min |                                  15–90 s |
| Whisper Base                                            |             30 s–3 min |                                   5–45 s |
| Alinhamento textual                                     |               segundos |                                 segundos |
| Alinhamento acústico adicional                          |             30 s–4 min |                                  10–90 s |
| Diagnóstico textual por verso e copiar/deslocar trechos | instantâneo a segundos |                           não requer GPU |
| Transferência de paródia por linha                      |               segundos |                           não requer GPU |
| Exportação 1080p                                        |       2–15 min ou mais | 30 s–5 min ou mais, se encoder acelerado |

Tempo de download excluído. GPU não garante aceleração do exportador web. Não somar etapas puladas. Reservar inicialmente 2–5 GB livres por projeto em processamento/exportação, com checagem dinâmica de espaço; stems WAV estéreo 44,1 kHz/16 bit de 4 minutos ocupam ~42 MB cada, e buffers/vídeo intermediário podem ser muito maiores.

## 7. Requisitos não funcionais e testes

- Privacidade: zero upload de áudio no modo navegador; buscas externas enviam somente parâmetros necessários; explicitar provedores e acesso à rede. Não usar áudio ou letra do usuário para treinamento.
- Desempenho: interface responsiva durante processamento; limitar concorrência; liberar buffers e sessões; detectar falta de memória/armazenamento; apresentar fallback manual.
- Acessibilidade: teclado, foco, leitores de tela, diagnósticos com texto além de cor, contraste e redução de movimento.
- Segurança: sanitizar textos/URLs e arquivos, validar tamanhos e tipos, evitar zip traversal em projetos, CSP compatível com workers/wasm; serviço remoto com isolamento e expiração.
- Licença: conservar GPL-3.0 e avisos do Kary, verificar dependências e pesos, disponibilizar código correspondente quando exigido, separar licenças de software de direitos de músicas/letras.
- Testes unitários: tokenização e contagem textual em português (ditongos, hiatos, exceções, elisões editáveis), delta por verso, mapeamento monotônico, pausas, repetição, cópia/deslocamento com preservação de durações, conflitos e desfazer, tempos inválidos, preservação de texto, cache, migração.
- Testes de integração: importação e exportação Kary, separação, cancelamento, múltiplas faixas, sincronização após seek/loop, mix final sem voz, fallback sem WebGPU, projeto reaberto sem rede.
- Testes de ponta a ponta: música original sem letra; original com letra; base pronta + original; base sem referência com edição manual; LRC existente; paródia com mais/menos sílabas sem impedir transferência por linha; versos omitidos e refrões repetidos; colagem por linha e palavra com deslocamento; voz-guia; animação com seed reproduzível e SVG seguro; aviso de procedência e exportação.
- Benchmark com pelo menos 10 músicas autorizadas de estilos distintos (frevo, samba, rock, rap, coros e gravações limpas), com referência manual de trechos por linha e palavra. Registrar dispositivo, runtime, modelo, versão, tempo, pico de memória, taxa de falhas, erro absoluto mediano/P90 de timestamps e tempo humano de revisão. Comparar mix original versus vocal separado, Tiny/Base/Small e alinhamento textual/acústico.
- Meta inicial de produto (a validar): diminuir em pelo menos 50% o tempo de trabalho técnico frente à produção manual. Meta técnica de mixer em arquivos de teste: diferença entre faixas abaixo de 30 ms após seek e reprodução, excluindo latência física de saída calibrável. Não prometer qualidade de reconhecimento de canto antes do benchmark.

## 8. Roadmap e critérios de aceite

| Fase                         | Entrega                                                                                                                                          | Critério de conclusão                                                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| 0 — Auditoria                | Fork, build/teste, mapa dos componentes e esquema, revisão de licenças, fixtures                                                                 | Kary original funciona e exporta; decisões registradas                                                                      |
| 1 — Base e autoria           | Wizard, busca LRCLIB, importação, projeto, editor original/paródia, diagnóstico textual inicial, avisos de procedência e reutilização de trechos | Usuário escreve e edita paródia mesmo sem IA; projeto reabre                                                                |
| 2 — Áudio multifaixa         | Player/mixer, formas de onda, separação local e cache                                                                                            | Ouvir vocal e instrumental em solo; exportar apenas instrumental; sem upload                                                |
| 3 — Sincronização automática | Whisper local, correção textual, importação de tempos, transferência por linha, edição por linha/palavra                                         | Gerar karaokê revisável da letra correta; transferir linhas e manter palavra opcional; marcar estimativas; teste com corpus |
| 4 — Refinamento musical      | Alinhamento acústico, mapa entre gravações, voz-guia, laços e diagnósticos avançados                                                             | Resolver casos de bases distintas e paródias sem encaixe trivial; manual sempre disponível                                  |
| 5 — Consolidação             | Serviço local/remoto opcional, biblioteca, formatos extras, lote, acessibilidade, testes                                                         | Mesmo projeto funciona em modos suportados; upload explícito; estimativas baseadas em medições                              |
| 6 — Visual                   | Templates Ameciclo, animação procedural, SVGs próprios e gerador textual de prompts                                                              | Seed reproduzível, fundo não interfere na letra, preview/export consistentes; prompt editável/copiável sem API externa      |

P0 = essencial, P1 = evolução, P2 = posterior. O MVP publicável inclui fases 0–3, modo por linha como padrão de paródia, cópia/deslocamento de trechos e exportação funcional; não esperar animações, servidor ou alinhamento avançado para disponibilizá-lo.

### Estimativa de tokens de agente de programação

| Fase  | Faixa estimada |
| ----- | -------------: |
| 0     |      15–30 mil |
| 1     |      35–80 mil |
| 2     |      40–90 mil |
| 3     |     45–100 mil |
| 4     |     40–100 mil |
| 5     |     40–100 mil |
| 6     |      20–55 mil |
| Total |    235–555 mil |

As faixas foram mantidas como orçamento conservador da versão anterior: remover sincronização silábica reduz escopo, enquanto reutilização de trechos e recursos visuais adicionam trabalho. Estimativa de entrada + saída acumulada, incluindo leituras, implementações e correções; não é contagem medida nem garantia. Revisar depois de auditar o fork. MVP fases 0–3: 135–300 mil tokens. Uso final das ferramentas locais de áudio não consome tokens de LLM.

## 9. Instruções para o agente de implementação

1. Clonar o Kary, fixar commit de referência, executar os comandos documentados pelo repositório e registrar o estado inicial. Não pressupor pnpm se o projeto usa Bun; preservar gerenciador e lockfile existentes.
2. Ler código de projetos/OPFS, parser, timing, player, timeline, preview, exportadores web e Rust, e testes; produzir mapa real de arquivos antes de refatorar.
3. Não implementar sincronização silábica nem refatorar o motor de letras para isso. Priorizar linhas, palavras e cópia temporal. Trabalhar em fases pequenas com testes, sem substituir recursos funcionais por mocks. Preservar compatibilidade; documentar migrações e flags experimentais.
4. Criar interfaces de assets, jobs e engine independentes da UI. Implementar navegador primeiro, serviço depois. Não usar APIs pagas ou enviar arquivos sem consentimento.
5. Registrar dependências, versões de modelos, origem, licenças, tamanho real e fallback. Implementar validação, cancelamento e erros claros.
6. Manter README com instalação local, execução, build estático, requisitos e benchmark reproduzível; documentar limites e decisões técnicas em ADRs.
7. Ao concluir cada fase, apresentar testes executados, limitações observadas, itens pendentes e como reproduzir. Não afirmar que uma integração funciona sem teste real.

## 10. Referências técnicas e decisões pendentes

- Lei 9.610/1998: https://www2.camara.leg.br/legin/fed/lei/1998/lei-9610-19-fevereiro-1998-365399-normaatualizada-pl.html — arts. 29, 46, 47, 68 e 89–93; orientação geral, não parecer jurídico.
- Kary: https://github.com/calico32/kary — base e README de funcionalidades/limitações.
- LRCLIB: https://lrclib.net/docs — API e granularidade de letras.
- Transformers.js: https://huggingface.co/docs/transformers.js/ — ASR local.
- ONNX Runtime Web: https://onnxruntime.ai/docs/tutorials/web/ — runtimes web.
- Separação web: https://github.com/incidentist/web-audio-separation — candidato, API/compatibilidade/licenças a verificar.
- Demucs: https://github.com/facebookresearch/demucs — alternativa nativa.
- Stable-ts: https://github.com/jianfch/stable-ts — alinhamento de texto conhecido.
- Faster-Whisper: https://github.com/SYSTRAN/faster-whisper — ASR no serviço opcional.
- Turbo Lyrics: https://github.com/LoggeL/turbo-lyrics — referência para alinhamento musical.
- AutoKaraoke: https://github.com/GiacoBot/AutoKaraoke — referência de pipeline local; não adotar edição temporal silábica.
- Essentia.js: https://github.com/MTG/essentia.js e Librosa: https://librosa.org/ — análise musical; validar licenças e integração.

Decisões ainda abertas: biblioteca e pesos definitivos após benchmark; representação de linhas/palavras e compatibilidade de estados de sincronização no Kary; implementação do contador textual em português; mecanismo de alinhamento CTC no navegador; formatos finais do renderizador; estratégia de coexistência com upstream; identidade visual e presets finais. O PRD propõe escolhas iniciais, não relata implementação realizada. O README público do Kary foi consultado, mas a auditoria completa dos arquivos internos e os testes de execução ainda não foram realizados.
