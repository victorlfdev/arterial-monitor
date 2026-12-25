import { Platform } from 'react-native';
import { UserError, toUserError } from '../lib/errors';
import { buildReportHtml, reportRange, summarizeReport, type ReportPeriod } from '../lib/report';
import { usingData } from './data-gate';
import { getAbout, getAllReadings, getAsNeeded, getDoseMarks, getIntakes, getReminders } from './localDB';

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

/** Gera o PDF dos últimos `days` dias, ou de uma semana guiada, e abre o compartilhamento do sistema. As doses só vão se pedidas. */
export async function shareReport({ name, includeDoses = false, ...period }: ReportPeriod & { name?: string; includeDoses?: boolean }): Promise<void> {
  try {
    const now = new Date();
    const range = reportRange(period, now);
    const [readings, reminders, about, marks, medications, intakes] = await usingData(() => Promise.all([
      getAllReadings(), getReminders(), getAbout(), includeDoses ? getDoseMarks() : undefined,
      includeDoses ? getAsNeeded() : [], includeDoses ? getIntakes() : [],
    ]));
    if (!summarizeReport({ ...range, readings }).count) throw new UserError('Não há medições neste período para gerar o relatório.');
    const html = buildReportHtml({ ...range, readings, name, reminders, about, marks, asNeeded: { medications, intakes }, now });
    if (Platform.OS === 'web') return await printOnWeb(html);

    const Print = await import('expo-print');
    const Sharing = await import('expo-sharing');
    // A4 a 72 ppp. O iOS ignora a margem do @page; 43 pontos são os mesmos 15 mm.
    const margins = { top: 43, right: 43, bottom: 43, left: 43 };
    const { uri } = await Print.printToFileAsync({ html, width: 595, height: 842, margins });
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Compartilhar relatório' });
    } else {
      await Print.printAsync({ uri });
    }
  } catch (error) {
    throw toUserError(error, 'Não foi possível gerar o relatório. Tente de novo.');
  }
}
