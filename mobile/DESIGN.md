# Design System: PressãoViva 2

Os valores vivem no código (`src/theme`). Este documento guarda as regras e o porquê; não repete a lista de hexadecimais.

## Para quem

Pessoas com hipertensão, muitas delas idosas. A tela precisa ser entendida de relance, com a fonte do sistema ampliada e por quem usa leitor de tela. Calma vem antes de energia: um número grande, uma ação clara, muito respiro.

## Cor

**Cor viva é preenchimento, nunca texto.** Coral, teal e as cores de classificação passam longe de 4,5:1 sobre branco.

| Token | Uso |
|---|---|
| `label`, `secondaryLabel`, `tertiaryLabel` | Todo texto. Os três são legíveis nas três superfícies |
| `systemBackground` | Superfície: cartão, campo, barra de abas |
| `secondarySystemBackground` | Fundo da tela |
| `tertiarySystemBackground` | Preenchimento neutro: trilho, botão secundário |
| `separator` / `controlBorder` | Linha decorativa / contorno de campo e chip (3:1) |
| `accent`, `onAccent`, `accentSoft` | Ação e seleção |
| `coral`, `teal`, `gradient*` + `onGradient` | Marca, só como preenchimento, com texto escuro por cima |
| `coralStrong`, `tealStrong` | Marca em linha, marcador, barra e ícone (3:1) |
| `coralSoft`, `tealSoft` | Fundo suave da marca |
| `pressure.{normal,elevated,high}.{fill,text,soft}` | Classificação: disco, texto, fundo |
| `{success,warning,danger}.{text,soft}` | Estado do app |

- Todos os tokens são `#RRGGBB` nas três plataformas. Não use `Color.ios` nem concatene alfa: para um fundo suave existe `soft`.
- Texto tem no mínimo 4,5:1 e gráfico 3:1, nos dois modos. `src/theme/__tests__/contrast.test.js` calcula isso com os tokens reais. Combinação nova de cor entra no teste.
- Cor de classificação significa classificação. Não decore com ela.
- **Nenhum estado só por cor.** Sempre há símbolo, forma ou palavra junto: ✓ no chip e no dia medido, disco com símbolo no selo, círculo e quadrado no gráfico.
- O gradiente coral, pêssego e teal aparece uma vez por tela, no `GradientButton`. O pêssego evita o cinza que surge ao misturar coral com teal.

## Ícone do app

Um braço com a braçadeira do aparelho: mostra o que o app faz, sem o coração com batimento que domina a categoria. O desenho fica em `assets/marca/gerar.py`, que gera todas as imagens (`python3 assets/marca/gerar.py`). Não edite os PNG à mão.

## Tipografia

Fonte do sistema. Use `useType()`: `<Text style={[type.body, { color: colors.label }]}>`.

- Texto corrido em 17; nada abaixo de 14. Pressão em 56 (destaque da tela) ou 32 (listas).
- **O `<Text>` do iOS e do Android já aplica a escala do sistema.** `scaleFont` devolve a base no celular e só multiplica na web. Nunca multiplique por `PixelRatio.getFontScale()`.
- `useFontScale()` serve para decidir layout, por exemplo empilhar.
- Números enormes usam `maxFontSizeMultiplier={maxScale.display}`; rótulos presos a um desenho, `maxScale.fixed`. Texto comum não tem teto.
- Não fixe altura de caixa com texto: use `minHeight` e deixe quebrar linha.

## Composição

- Margem da tela 16. Entre seções, 20 a 24; dentro delas, 8 a 12.
- `Section` é título sobre a tela, sem caixa. `Card` é a superfície de **um** objeto. Não coloque `Card` dentro de `Card` nem `Banner` dentro de `Card`.
- Uma ação principal por tela. As demais são `secondary` ou `ghost`.
- Raio: 12 em controles, 18 em cartões, pílula em chips, selos e no botão principal.
- Sombra: `card` (quase imperceptível, só no claro) e `overlay` (aviso flutuante).

## Componentes

Em `src/components/ui`, salvo o gráfico. Todo alvo de toque tem 48 ou mais.

| Componente | Observação |
|---|---|
| `Icon` | Nomes tipados; um nome fora da lista não compila. Sempre decorativo: o rótulo fica no controle |
| `GradientButton`, `Button` | Desativado troca de cor, não de opacidade |
| `Field` | Erro e dica ligados ao campo. `large` para pressão e pulso; nele a unidade sobe para o rótulo |
| `Chip` | `radio` para uma opção, `checkbox` para várias |
| `SwitchRow` | A linha inteira alterna |
| `Badge` | Classificação. Texto em `.text`, cor viva só no disco |
| `ReadingCard` | Pressão neutra em 32; a cor fica no selo. Toca e abre; não tem botões |
| `WeekStrip`, `ProgressBar` | Meta da semana |
| `Banner` | `info`, `attention`, `urgent`. Texto lido de uma vez; botões em `children` |
| `EmptyState`, `ErrorState`, `SyncStatus` | Nada ainda, falhou, onde estão os dados |
| `showToast` | 5 s, até 4 linhas, anunciado por leitor de tela. Não use para o que exige decisão |
| `PressureTrendChart` | `src/components/pressure-trend-chart.tsx` |

### Gráfico

- Segmentos retos entre medições. Nada de curva suavizada: ela inventa valores.
- Até 30 medições, um ponto cada; depois, média do dia; acima de 45 dias, média da semana. A legenda diz qual.
- Datas na posição real do tempo. O eixo Y parte dos dados, com folga, e não do zero.
- A referência residencial (130/80) é tracejada e tem o valor em destaque no eixo.

### Telas fora do app

A tela do alarme e o widget são nativos (`mobile/modules/alarme`), com as mesmas cores em `res/values/alarme_colors.xml` e na versão `values-night`. Mudou um token usado lá, mude os dois. No alarme, o nome do remédio é o maior texto da tela e encolhe só para nenhuma palavra ser cortada; "Tomei" é o único botão de destaque e "Parar o som" fica fixo no rodapé, fora da rolagem.

### Primeira abertura

Uma ação principal por passo, com "Voltar", "Passo 2 de 6" escrito e "Agora não" no que é opcional. Em Ajustes, dado sensível (sexo, gravidez, nascimento) não aparece no resumo: só dentro da tela.

## Movimento

Curto e funcional (`motion`). `useReduceMotion()` desliga a entrada do aviso e troca a transição de tela por fade.

## Navegação

Quatro abas, em `src/components/tabs.ts`: Hoje, Remédios, Histórico, Ajustes. No celular, `NativeTabs`. No tablet, na web e com letra acima de 130% (a nativa cortaria os nomes), `adaptive-tabs.tsx`: embaixo, ou ao lado a partir de 840 de largura, porque `NativeTabs` não vai para o lado no Android e, na web, cobre o cabeçalho. A escolha é feita uma vez, ao abrir: trocar de barra ao girar perderia o que foi digitado.

As pilhas usam `useStackOptions()`. A tela inicial de cada aba não tem cabeçalho: o título é o primeiro item do conteúdo e se alinha a ele. Hoje é a rota `/` por causa de `unstable_settings` no layout raiz e no de `(home)`; tire um dos dois e a web volta a abrir em ordem alfabética.

### Tela larga

`useTwoColumns()` diz quando cabem duas colunas, já contando a letra ampliada: Hoje põe o de agora de um lado e o resto do outro; Remédios abre o escolhido ao lado da lista; Histórico põe o gráfico ao lado das medições. As outras telas seguem em uma coluna de até 640. Virar o tablet nunca descarta o que foi digitado.

## Simplicidade

- **Uma palavra para cada coisa.** Na tela é "remédio" e "horário"; "lembrete" é nome interno.
- **Uma pergunta por passo** no que é novo. O opcional fica recolhido em "Mais opções".
- **Lista só mostra e abre.** Editar e excluir ficam na tela do item, com nome e hora na confirmação.
- **"Tomei" é o botão mais forte** do cartão "Agora", que só reúne doses do mesmo horário (`src/lib/due-doses.ts`). Com vários remédios, os nomes ficam menores para o botão caber na tela.
- O que é técnico fica em Ajustes, "Mais opções". Um problema lá dentro aparece escrito no caminho até ele.
