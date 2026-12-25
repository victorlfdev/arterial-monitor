import { requireOptionalNativeModule, type NativeModule } from 'expo';
import type { PhotoPass } from '@/lib/ocr';

export declare class VisorModule extends NativeModule {
  /** Lê a foto com o lado maior de até `longSide` e girada em `rotation` graus. */
  read(uri: string, longSide: number, rotation: number): Promise<PhotoPass>;
}

/** null onde o módulo não existe: iOS, web, Expo Go e testes. */
export default requireOptionalNativeModule<VisorModule>('Visor');
