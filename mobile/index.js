// As tarefas de segundo plano precisam existir mesmo quando o sistema abre o app em segundo plano,
// sem tela: o Expo Router só carrega as rotas sob demanda.
import './src/services/background-sync';
import './src/services/family-watch';
import 'expo-router/entry';
