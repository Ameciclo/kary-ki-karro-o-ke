# Ki-Karro-Okê

O **Ki-Karro-Okê** é um editor de karaokês e paródias desenvolvido pela Ameciclo a partir do [Kary](https://github.com/calico32/kary). Você pode escrever a letra, marcar a sincronia, escolher o visual e exportar um vídeo. O fluxo manual funciona no navegador, sem servidor de processamento nem uso obrigatório de inteligência artificial.

> O projeto está em desenvolvimento. Alguns recursos estão identificados como **“em breve”**, e a disponibilidade dos plugins depende do navegador, de serviços externos ou do servidor opcional.

![Tela inicial do Ki-Karro-Okê, com opções de criar e importar projetos](docs/imagens/inicio.png)

## O que já é possível fazer

### Criar e editar

- Criar um projeto com título e artista; áudio, vídeo e imagem podem ser adicionados agora ou depois.
- Escrever e revisar letras e paródias, com prévia, configurações de estilo e fundos animados.
- Marcar a sincronia manualmente por linha ou palavra e ajustá-la na linha do tempo.
- Gravar voz e, quando permitido pelo navegador e pelo dispositivo, vídeo.
- Importar e exportar projetos `.kary`, letras e sincronia; exportar o resultado em vídeo.
- Usar a interface em português ou inglês.

![Página de novo projeto com busca de música e seleção de servidor](docs/imagens/novo-projeto.png)

![Editor de letra com prévia de uma paródia de exemplo](docs/imagens/editor.png)

### Plugins e assistentes

O painel de plugins indica onde cada ferramenta roda: **no navegador**, em um **servidor de processamento** ou por meio de um **serviço na internet**.

| Recurso                                                  | Onde funciona                                                    | Observações                                                         |
| -------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------- |
| Importar/exportar letras, detectar BPM e fundos animados | Navegador                                                        | Não precisa do servidor de processamento.                           |
| Buscar letra no LRCLIB                                   | Internet                                                         | Depende da disponibilidade do serviço.                              |
| Buscar e baixar música                                   | Internet e, para busca por nome e algumas URLs, servidor         | Use somente fontes autorizadas.                                     |
| Separar voz, transcrever áudio e alinhar letra           | Servidor opcional                                                | Podem exigir downloads de modelos e bastante espaço ou memória.     |
| Assistentes de imagem e paródia                          | Ferramentas online opcionais; geração local de capa com servidor | Você escolhe o que compartilhar e quando usar uma ferramenta de IA. |

As letras podem ser escritas manualmente tanto no editor quanto no assistente de criação. Os assistentes são opcionais; o fluxo pede confirmação antes de substituir letra ou sincronia.

![Painel de plugins com categorias e indicação de onde cada ferramenta roda](docs/imagens/plugins.png)

**Ainda planejados:** correção de afinação, cantor automático e geração de vídeo por IA aparecem marcados como “em breve”; não são recursos concluídos.

## Começar no seu computador

Este passo a passo usa o **Linux** e o [Bun](https://bun.sh/). Consulte o [guia de instalação](docs/INSTALACAO.md) para mais detalhes.

```bash
git clone https://github.com/Ameciclo/kary-ki-karro-o-ke.git
cd kary-ki-karro-o-ke
bun install
bun run dev
```

Abra no navegador o endereço local mostrado no terminal, normalmente `http://localhost:5173`. Para iniciar um projeto, clique em **Novo**, informe título e artista e escolha **Criar e abrir editor** ou o assistente de criação. Adicione mídia agora ou mais tarde.

Por padrão, `bun run dev` disponibiliza o editor também em interfaces de rede. **Use apenas redes confiáveis**: o servidor de desenvolvimento não tem senha. Para restringir ao próprio computador:

```bash
bun run dev:local
```

Em outro computador, os dados são armazenados no navegador desse computador. Acesso por HTTP em endereço de rede pode impedir armazenamento e gravação por não ser considerado um contexto seguro.

## Servidor de processamento opcional

O servidor acrescenta recursos como separação vocal, transcrição, alinhamento e geração local de capa. Ele não é necessário para criar ou editar manualmente um projeto.

Na página **Como instalar o servidor?** do aplicativo há um passo a passo para Linux. Com Docker e Docker Compose já instalados, o instalador é executado na pasta do código:

```bash
bash scripts/install-ki-karro-oke-server.sh
```

O instalador informa o endereço `http://localhost:8000` e um **token**. Guarde o token em segredo e use-o para cadastrar o servidor no editor. A página do próprio servidor permite escolher modelos para download antecipado; a imagem Docker ainda inclui os programas de todos os serviços. Os modelos também podem ser baixados no primeiro uso, e a instalação pode exigir vários gigabytes.

**Segurança:** a configuração Docker atual publica a porta 8000 na rede por padrão. Use uma rede confiável e não exponha a porta à internet. Veja requisitos, recuperação do token e soluções de problemas em [docs/INSTALACAO.md](docs/INSTALACAO.md).

### Usar GPU NVIDIA (opcional)

Por padrão, o servidor é instalado para usar **CPU**. Uma GPU NVIDIA compatível pode acelerar a geração de capas e outros processamentos que ofereçam suporte a ela; o editor manual não precisa de GPU.

1. Verifique se o driver NVIDIA está instalado e se `nvidia-smi` reconhece a placa.
2. Instale e configure o [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html) para que o Docker possa acessar a GPU.
3. Na pasta do projeto, instale ou atualize o servidor com:

   ```bash
   bash scripts/install-ki-karro-oke-server.sh --gpu
   ```

O comando reconstrói os contêineres com suporte NVIDIA e pode baixar arquivos grandes. Ele reutiliza o token e os volumes existentes; não é necessário apagar os modelos. Para manter a configuração de GPU ao regenerar o servidor, use `--gpu` novamente.

Depois de iniciado, confira se o PyTorch dentro do contêiner reconhece a GPU:

```bash
docker exec ki-karro-oke-server python -c "import torch; print('GPU disponível:', torch.cuda.is_available())"
```

O resultado `True` confirma o acesso da instalação PyTorch à GPU, mas não garante que todos os plugins a utilizem. Modelos grandes também podem exceder a memória da placa. Veja mais detalhes no [guia de instalação](docs/INSTALACAO.md).

## Onde ficam meus projetos?

Os projetos e suas mídias ficam no **OPFS**, armazenamento privado do navegador associado ao endereço do site. As preferências e os servidores cadastrados ficam no armazenamento local do navegador.

- Limpar os dados do site pode apagar projetos e configurações.
- Outro navegador, computador, nome de host ou porta usa outro armazenamento: um projeto em `localhost:5173` não aparece automaticamente em `karaoke.localhost:5173`.
- Algumas configurações ou janelas privativas podem bloquear o OPFS; nesse caso, use uma janela normal e confira as permissões.
- Para backup ou transferência, exporte o projeto como **`.kary`** e guarde o arquivo em lugar seguro.

## Dicas para letra e sincronia

No editor, cada linha escrita corresponde a uma linha de letra. Linhas vazias, comentários `//` e comandos não são exibidos no vídeo. Para organizar a letra, use seções como `[Verso 1]` e `[Refrão]`. Os comandos `[break]` e `[batchbreak]` controlam quebras da apresentação.

No painel de sincronia, é possível marcar tempos por linha ou por palavra e ajustar visualmente na linha do tempo. Confira a prévia antes de exportar. A renderização no navegador pode demorar; existe também um [renderizador nativo](native-renderer/README.md).

## Desenvolvimento e contribuição

```bash
bun run check       # verificação Svelte e TypeScript
bun run test        # testes unitários
bun run test:e2e    # testes de interface com Playwright
```

Sugestões, relatos de problemas e contribuições são bem-vindos. O [README anterior do Kary](docs/KARY-ORIGINAL.md) foi preservado como referência histórica; ele pode não refletir as mudanças deste fork.

## Créditos e licença

Ki-Karro-Okê é um fork da Ameciclo baseado no trabalho do projeto [Kary](https://github.com/calico32/kary). O código é distribuído sob a licença **GNU GPL-3.0**; consulte [LICENSE](LICENSE).
