# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Stack

Expo SDK 57, React Native 0.86.3, TypeScript, Expo Router (NativeTabs), Zustand, expo-sqlite, react-native-svg

## Users

Pessoas com hipertensão ou em investigação que medem a pressão em casa, muitas delas idosas. Usam o app no meio da rotina: medir, anotar, seguir o dia. Quem instala o servidor costuma ser outra pessoa, da família. O médico não usa o app; recebe o relatório.

## Product Purpose

Transformar medições feitas em casa em um relatório que o médico consegue usar. O sucesso é a pessoa chegar à consulta com medições suficientes, em horários regulares, e o médico entender o quadro em uma página.

## Positioning

Medições em casa que viram um relatório útil para o médico, seguindo a Diretriz Brasileira de Hipertensão 2025 (SBC). Metas e conquistas são um meio de manter a constância, não o produto.

## Operating Context

- Celular em pé; tablet em pé ou deitado; pt-BR, com internet intermitente
- Medições de manhã e à noite; lembretes opcionais, nos horários que a pessoa escolher
- Tudo é gravado primeiro no aparelho e sincronizado depois, se a pessoa entrar em uma conta, com o servidor da família (Express e SQLite em Docker)

## Capabilities and Constraints

**Implemented:**
- Registro e edição de medições, com data e hora; leitura do visor por foto, sempre conferida pela pessoa
- Classificação pelas faixas da SBC 2025 e média residencial comparada com 130/80
- Semana de medição guiada (3 de manhã e 3 à noite, 4 a 6 dias)
- Histórico, gráfico e relatório em PDF
- Primeira abertura guiada: entrar ou usar sem conta, nome, nascimento, sexo, gravidez (só se fizer sentido), objetivo, lembretes e como medir
- Lembretes de medição e de remédios. No Android, o remédio toca como alarme em tela cheia, mesmo com o aparelho bloqueado, com "Tomei", "Lembrar em 10 min" e "Parar o som"; a medição avisa por notificação, ou alarme se a pessoa quiser
- Voz no alarme, opcional e desligada de início: diz o remédio e a dose e confirma o "Tomei". "Ouvir", na tela do alarme, repete quando a pessoa pedir
- Remédio com dose em texto livre, horários escolhidos ou de tantas em tantas horas, dias da semana ou a cada N dias, duração ou último dia, e um estoque para todos os horários; dose tomada, pulada com motivo ou sem marcação
- Correção das doses de hoje e dos 7 dias anteriores, com a hora em que a pessoa tomou
- Remédios "se necessário", sem horário: marcar que tomou, ver a última vez e, se a pessoa anotou o intervalo da receita, uma confirmação antes dele. Vão no relatório
- Widget com o próximo aviso do dia, sem valores de pressão nem nomes de remédio
- Doses marcadas no relatório, como a pessoa as marcou
- Família: outra pessoa com conta acompanha as doses, com convite e consentimento, que pode ser retirado
- Bloqueio opcional do app pela digital, rosto ou senha do aparelho
- Exportar e restaurar uma cópia dos dados; ver aparelhos conectados; excluir a conta
- Meta semanal, sequência com pausa e conquistas de constância
- Apple Saúde e Health Connect, opcionais
- Login opcional com conta Google, só no Android; sincronização por revisão com o servidor da família: medições, lembretes de remédio, doses tomadas e puladas, remédios se necessário, semanas, pausas, nome e dados da pessoa
- Dados separados por conta no mesmo aparelho
- 4 abas: Hoje, Remédios, Histórico, Ajustes. Conquistas fica dentro do Histórico
- Hoje muda com a hora: o remédio do horário, com "Tomei" em um toque, ou medir; a última medição está sempre à vista
- Se a última medição, de até 12 horas, pede atendimento, Hoje repete o aviso do resultado no topo, com "Ligar 192"
- Quem acompanha alguém vê em Hoje, em uma linha, as doses que a pessoa marcou
- A lista de remédios diz quantos comprimidos restam e, perto do fim, até que dia duram
- Cadastro de remédio em três passos: nome, horários e conferência; o resto é opcional

**Constraints:**
- Só entram no servidor os e-mails que quem cuida dele autorizou; uma pessoa só vê dados de outra se for convidada por ela, e só o que ela permitir
- Sair da conta não apaga os dados dela do aparelho
- Ligar, desligar ou mudar um lembrete de remédio vale em todos os aparelhos da conta; os de medir são de cada aparelho
- Com conta, o app também sincroniza fechado: a dose marcada no alarme sobe assim que houver internet, e o resto, de tempos em tempos, quando o sistema deixar
- Um lembrete mudado em outro aparelho só muda o aviso deste depois que o app sincroniza aqui: na hora, se for aberto com internet; fechado, pode demorar
- A voz do alarme depende de o aparelho ter uma em português que funcione sem internet; sem ela, o alarme toca só com o som
- Alarme em tela cheia, voz e widget só existem no Android; no iPhone, os avisos são notificações
- "Sem marcação" nunca é apresentado como "não tomou"
- Os remédios "se necessário" não tocam e não são mostrados à família
- O intervalo de um remédio "se necessário" é o que a pessoa anotou: o app mostra os fatos, não aconselha nem impede
- O aviso à família depende da internet dos dois aparelhos e pode atrasar: não é serviço de emergência
- A gravidez e a idade só acrescentam alertas, nunca retiram um
- Leitura por foto e apps de saúde não existem no navegador nem no Expo Go; lembretes não existem no navegador
- O app não protege os dados além do que o aparelho e a rede já protegem, e não pode dizer o contrário

## Brand Commitments

- Nome: PressãoViva
- Coral e teal como marca, só em preenchimentos; regras em `DESIGN.md`
- Modo claro e escuro automáticos
- Texto em português do Brasil, simples, sem alarme

## Product Principles

1. **Nunca premiar o valor da pressão.** Conquistas dependem só de medir, cumprir a rotina e marcar remédios. Premiar número baixo convida a esconder número alto.
2. **O relatório vem primeiro.** Uma função nova precisa melhorar as medições ou a conversa com o médico.
3. **Informar sem diagnosticar.** Nada de sugerir remédio, dose ou mudança de tratamento. Em valores muito altos, dizer com clareza quando procurar atendimento.
4. **O aparelho basta.** Registrar, consultar e gerar o relatório funcionam sem rede e sem servidor.
5. **Só o que é verdade.** Sem dados fictícios, sem "em breve" e sem promessa de proteção que não existe.
6. **Calma e clareza.** Uma ação principal por tela; o que é técnico fica em "Mais opções". Quem nunca usou o app precisa achar os remédios sem ajuda.

## Accessibility & Inclusion

- Texto acompanha a fonte do sistema, e as telas funcionam a 200%
- Alvos de toque de 48 ou mais, com rótulo para leitor de tela
- Contraste mínimo de 4,5:1 no texto, verificado em teste
- Nenhum estado indicado só por cor
