import { Platform } from 'react-native';
import { UserError, toUserError } from '../lib/errors';
import { filterByDays } from '../lib/readingStats';
import { buildReportHtml } from '../lib/report';
import { getAllReadings, getReminders } from './localDB';

/** Imprime em um quadro à parte: window.print() imprimiria a tela do app, não o relatório. */
function printOnWeb(html: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0';
    frame.srcdoc = html;
    frame.onload = () => {
      const target = frame.contentWindow;
      if (!target) {
        frame.remove();
        reject(new Error('iframe sem janela'));
        return;
      }
      target.onafterprint = () => frame.remove();
      target.focus();
      target.print();
      resolve();
    };
    document.body.appendChild(frame);
  });
}

/** Gera o PDF das medições dos últimos `days` dias e abre o compartilhamento do sistema. */
export async function shareReport({ days, name }: { days: number; name?: string }): Promise<void> {
  try {
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
    const [all, reminders] = await Promise.all([getAllReadings(), getReminders()]);
    const readings = filterByDays(all, days, now);
    if (!readings.length) throw new UserError('Não há medições neste período para gerar o relatório.');
    // Uma medição pode estar alguns minutos à frente do relógio; ela também entra.
    const to = new Date(now.getTime() + 5 * 60_000);
    const html = buildReportHtml({ readings, from, to, name, reminders, now });
    if (Platform.OS === 'web') return await printOnWeb(html);

    const Print = await import('expo-print');
    const Sharing = await import('expo-sharing');
    // A4 a 72 ppp.
    const { uri } = await Print.printToFileAsync({ html, width: 595, height: 842 });
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Compartilhar relatório' });
    } else {
      await Print.printAsync({ uri });
    }
  } catch (error) {
    throw toUserError(error, 'Não foi possível gerar o relatório. Tente de novo.');
  }
}
