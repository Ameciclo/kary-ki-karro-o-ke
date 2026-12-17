# Instalação do Ki-Karro-Okê (Linux)

Este guia cobre a **primeira instalação**: o editor no navegador e o servidor
local opcional de processamento (separação de voz, transcrição, alinhamento,
download e geração de capas com IA).

O editor funciona **sem nenhum servidor** — ele é local-first (letra, sincronia,
prévia e exportação). O servidor só é necessário para os plugins marcados como
"usa o servidor local".

## 1. Requisitos

| Item      | Mínimo                              | Observações                                                          |
| --------- | ----------------------------------- | -------------------------------------------------------------------- |
| Navegador | Chrome/Chromium ou Firefox recentes | Precisa de acesso a `localhost`                                      |
| Node/Bun  | Bun ≥ 1.x (ou Node ≥ 20)            | Para rodar o editor em desenvolvimento                               |
| Docker    | Docker Engine + plugin `compose`    | Só para o servidor de processamento                                  |
| Disco     | ~10 GB livres                       | Imagens + modelos (DreamShaper ~5 GB, Ollama ~2 GB, Whisper ~0,5 GB) |
| Memória   | 8 GB de RAM                         | Geração de capa em CPU usa bastante RAM                              |

Verifique o Docker:

```bash
docker --version
docker compose version
```

Se o `docker` pedir permissões, adicione seu usuário ao grupo docker
(`sudo usermod -aG docker $USER`) e **faça login de novo**, ou rode os comandos
com `sudo`.

## 2. Rodar o editor

Na pasta do projeto:

```bash
bun install
bun run dev
```

Por padrão, esse comando disponibiliza o editor também na rede local. Use-o
apenas em uma rede confiável: outras pessoas na rede podem acessar o servidor de
desenvolvimento, que não é protegido por senha. Não exponha a porta à internet.
Para limitar o acesso ao próprio computador, use `bun run dev:local`.

O Vite mostra os endereços de rede disponíveis no terminal. Em outro computador,
o navegador usa seu próprio armazenamento; além disso, o endereço HTTP da rede
pode não ser considerado seguro pelo navegador, impedindo armazenamento de
projetos, gravação e outros recursos. Um endereço `localhost` usado em outro
computador aponta para esse outro computador, não para o servidor da Ameciclo.

Abra o endereço mostrado no terminal (normalmente `http://localhost:5173`).
Em navegadores que resolvem nomes `.localhost`, também é possível usar
`http://karaoke.localhost:5173` — se o terminal mostrar outra porta, use essa
porta no endereço amigável. O nome sem porta só funciona se houver um servidor
configurado para atendê-lo na porta 80, o que este instalador não faz.

**Atenção aos projetos existentes:** `karaoke.localhost` e `localhost` são
origens diferentes no navegador. Projetos e servidores cadastrados em um
endereço não aparecem automaticamente no outro, nem em outra porta. Continue
usando o endereço antigo ou exporte seus projetos como `.kary` e importe-os
no novo endereço; cadastre novamente o servidor. Não limpe os dados do endereço
antigo antes de conferir os backups. Se o nome amigável não abrir no seu
navegador, use o endereço `localhost` mostrado no terminal.

## 3. Instalar o servidor de processamento (opcional, recomendado)

Na pasta do projeto, um único comando gera e sobe tudo
(FastAPI + yt-dlp + Ollama) via Docker Compose:

```bash
bash scripts/install-ki-karro-oke-server.sh
```

- O script reutiliza o token de instalações anteriores (fica em
  `ki-karro-oke-server/.env`).
- Ao final ele imprime o **token** — guarde-o.
- O link de acesso rápido exibido no terminal abre a página com o token já
  preenchido. Ele contém a senha: **não compartilhe o link nem a saída do
  terminal**. O token fica no fragmento (`#`), que não é enviado na requisição
  HTTP, e a página o remove do endereço ao abrir. Outros programas locais ou
  extensões do navegador ainda podem ver o link antes disso.
- Para regenerar mais tarde (novos serviços), rode o mesmo comando de novo.
- Abra **http://localhost:8000/** e conecte com o token. A página mostra os
  modelos detectados e permite instalar, adicionar outros à fila, cancelar ou
  remover cada um. Ela não cadastra o servidor no editor.
- Remover pede confirmação e apaga apenas os arquivos conhecidos do modelo;
  não apaga projetos ou volumes inteiros. Para evitar conflitos, aguarde ou
  cancele as tarefas antes de remover. O modelo do Ollama pode ser compartilhado
  por outros aplicativos usando o mesmo servidor Ollama.
- O modelo de alinhamento passa a usar `/models/whisper` no volume persistente.
  Caches antigos em outros locais não são migrados nem apagados automaticamente.
  Modelos podem ser baixados outra vez quando usados após sua remoção.
- A página permite solicitar o cancelamento. Os próximos modelos não serão
  iniciados, mas algumas bibliotecas precisam terminar a etapa atual; o Ollama
  pode continuar o download independentemente. Modelos concluídos são mantidos.
- A imagem Docker ainda inclui os programas de todos os serviços: a seleção nessa
  página controla o download antecipado dos **modelos**, não o tamanho inicial
  da imagem. Alguns modelos também são baixados automaticamente no primeiro uso.
- O Docker publica a porta 8000 na rede por padrão. Use uma rede confiável, não
  exponha a porta à internet e mantenha o token em segredo.

**GPU NVIDIA (opcional):** acelera bastante a geração de capas. Exige drivers
NVIDIA + [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/install-guide.html):

```bash
bash scripts/install-ki-karro-oke-server.sh --gpu
```

Sem GPU, tudo funciona — a capa apenas leva alguns minutos por imagem.

## 4. Conectar o editor ao servidor

1. No editor, abra a aba **Plugins**.
2. Clique em **▸ servidores** (canto superior direito).
3. Preencha: **Nome** (ex.: "Servidor local"), **URL** `http://localhost:8000` e
   o **token** do passo anterior.
4. Clique em **Adicionar** e depois em **Testar** — deve aparecer a latência em
   verde.

## 5. Baixar os modelos com antecedência

Os modelos são baixados **na primeira utilização** de cada serviço, dentro do
contêiner (não no terminal). Para baixar tudo de uma vez, com barra de
progresso:

1. Em **▸ servidores**, clique em **Instalar modelos** no seu servidor.
2. Confirme (~7–8 GB no total). O relatório detalhado fica em
   "tarefas e resultados".

Isso evita esperas na primeira separação/transcrição/capa.

## 6. Verificação rápida

- **Testar** no painel de servidores → latência verde.
- **Instalar modelos** → barra avança por etapa e termina em azul.
- Plugins → **Separar voz** ou **Gerar capa** → a lista lateral mostra o
  spinner girando e a barra de progresso com a fase atual
  (ex.: "baixando · 12,4/66 MB" ou "gerando imagem · passo 14/25").

## Solução de problemas

- **Janela anônima/privativa:** alguns navegadores (notadamente o Firefox) bloqueiam
  o armazenamento local nessas janelas — o app avisa e não deixa criar projetos.
  Para testar o fluxo "sem servidor", use uma janela **normal** e remova o servidor
  no painel, em vez de usar uma janela anônima.
- **Esqueceu o token do servidor?** Ele fica salvo na instalação:
  `cat ki-karro-oke-server/.env` (linha `KIKARRO_TOKEN=`), ou no
  `ki-karro-oke-server/README.md`.
- **"Serviço desconhecido"** ao usar um plugin → a instalação local é antiga.
  Rode de novo `bash scripts/install-ki-karro-oke-server.sh` (o token é mantido)
  e aguarde o rebuild.
- **Ollama indisponível** → o contêiner do Ollama não subiu:
  `cd ki-karro-oke-server && docker compose --profile image up -d`.
- **Disco cheio** → os modelos ficam em volumes Docker (`kikarro-models`,
  `kikarro-ollama`) e não são rebaixados. Libere espaço antes de reinstalar.
- **Porta 8000 ocupada** → pare o serviço que a usa, ou edite
  `ki-karro-oke-server/docker-compose.yml` e a URL cadastrada no editor.
- Documentação da API do servidor: `http://localhost:8000/docs`.
