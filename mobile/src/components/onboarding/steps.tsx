import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import type { Href } from "expo-router";
import { HowToSteps } from "@/components/home/how-to";
import { maskTime } from "@/components/home/reading-form-model";
import { AlarmCheck } from "@/components/settings/alarm-check";
import { BlockedNotice } from "@/components/settings/blocked-notice";
import { formatTime } from "@/components/settings/format";
import { LinkRow } from "@/components/settings/link-row";
import { useSignIn } from "@/components/settings/use-sign-in";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { GradientButton } from "@/components/ui/gradient-button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Field } from "@/components/ui/input";
import { SwitchRow } from "@/components/ui/switch-row";
import { useAction } from "@/components/use-action";
import { comparableName } from "@/lib/names";
import { getAlertSettings, getReminderState, saveAlertSettings, type AlertSettings } from "@/services/notifications";
import useAppStore from "@/store/useAppStore";
import { radius, spacing, useAppColors, useType } from "@/theme";
import type { Purpose } from "@/types";
import { PersonFields, useAboutForm } from "./about-form";
import { PURPOSES } from "./about-model";
import { StepFrame } from "./step-frame";
import { readTime, TIME_ERROR } from "./time";

export interface StepProps {
  position: { number: number; total: number } | null;
  onBack: () => void;
  onNext: () => void;
}

function Failure({ message }: { message: string | null }) {
  const colors = useAppColors();
  const type = useType();
  return message
    ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={[type.body, { color: colors.danger.text }]}>{message}</Text>
    : null;
}

// ---------------------------------------------------------------- Boas-vindas

const WHAT_IT_DOES: { icon: IconName; text: string }[] = [
  { icon: "heart", text: "Anote a pressão que você mede em casa." },
  { icon: "bell", text: "Receba avisos para medir e para tomar os remédios." },
  { icon: "document", text: "Leve um relatório pronto para a consulta." },
];

/** Tempo máximo esperando os dados da conta. Depois disso, a pessoa segue e eles chegam quando der. */
const FIRST_SYNC_MS = 12_000;

export function Welcome({ onStart }: { onStart: () => void }) {
  const colors = useAppColors();
  const type = useType();
  const account = useAppStore(state => state.account);
  const { enter, busy, notice, supported } = useSignIn();
  const [fetching, setFetching] = useState(false);
  const [open, setOpen] = useState(false);

  const signIn = async () => {
    if (!await enter()) return;
    setFetching(true);
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      useAppStore.getState().fetchReadings().catch(() => {}),
      new Promise<void>(resolve => { timer = setTimeout(resolve, FIRST_SYNC_MS); }),
    ]);
    clearTimeout(timer);
    onStart();
  };

  if (fetching) {
    return (
      <View accessibilityLiveRegion="polite" style={[styles.waiting, { backgroundColor: colors.secondarySystemBackground }]}>
        <ActivityIndicator size="large" color={colors.accent} />
        <Text style={[type.body, styles.centered, { color: colors.label }]}>Buscando os dados da sua conta…</Text>
      </View>
    );
  }

  return (
    <StepFrame
      title="Boas-vindas ao PressãoViva" position={null} onBack={() => {}}
      actions={account ? <GradientButton title="Continuar" onPress={onStart} /> : supported ? (
        <>
          {notice && <Banner {...notice} />}
          <GradientButton title="Entrar com Google" loading={busy} onPress={() => { void signIn(); }} />
          <Text style={[type.footnote, styles.centered, { color: colors.secondaryLabel }]}>
            Para quem tem um e-mail autorizado no servidor da família.
          </Text>
          <Button title="Usar sem conta" variant="secondary" disabled={busy} onPress={onStart} />
        </>
      ) : <GradientButton title="Começar" onPress={onStart} />}
    >
      <View style={styles.list}>
        {WHAT_IT_DOES.map(({ icon, text }) => (
          <View key={icon} accessible style={styles.line}>
            <View style={[styles.disc, { backgroundColor: colors.tealSoft }]}><Icon name={icon} size={24} color={colors.label} /></View>
            <Text style={[type.body, styles.grow, { color: colors.label }]}>{text}</Text>
          </View>
        ))}
      </View>
      {account && <Text style={[type.body, { color: colors.label }]}>Você entrou como {account.email}.</Text>}
      <View>
        <Text style={[type.callout, { color: colors.secondaryLabel }]}>
          O PressãoViva não é um dispositivo médico: ele não mede a pressão, não faz diagnóstico e não substitui a consulta.
        </Text>
        <LinkRow quiet title="Onde ficam meus dados?" expanded={open} onPress={() => setOpen(value => !value)} />
        {open && (
          <Text style={[type.callout, { color: colors.secondaryLabel }]}>
            Tudo fica guardado neste aparelho. Sem conta, nada é enviado a um servidor. Se você entrar, uma cópia vai para o servidor da família, para aparecer nos seus outros aparelhos. Quem cuida do servidor pode ver essa cópia. Dá para entrar ou sair depois, em Ajustes.
          </Text>
        )}
      </View>
    </StepFrame>
  );
}

// ---------------------------------------------------------------- Sobre você

export function AboutStep({ position, onBack, onNext }: StepProps) {
  const form = useAboutForm({ nameRequired: true });
  const [run, busy, error] = useAction();
  const save = () => run(async () => { if (await form.save()) onNext(); });
  return (
    <StepFrame
      title="Sobre você" position={position} onBack={onBack}
      actions={<><Failure message={error} /><GradientButton title="Continuar" loading={busy} onPress={() => { void save(); }} /></>}
    >
      <PersonFields form={form} nameLabel="Como quer ser chamado" />
    </StepFrame>
  );
}

export function PurposeStep({ position, onBack, onNext }: StepProps) {
  const colors = useAppColors();
  const type = useType();
  const saved = useAppStore(state => state.about.purpose);
  const [draft, setDraft] = useState<Purpose | null>(null);
  const [run, busy, error] = useAction();
  const chosen = draft ?? saved;
  const save = () => run(async () => {
    if (chosen !== saved) await useAppStore.getState().setAbout({ purpose: chosen });
    onNext();
  });
  return (
    <StepFrame
      title="Para que você mais vai usar o app?" intro="Isso muda só o que o app destaca para você. Dá para trocar depois, em Ajustes, Meus dados."
      position={position} onBack={onBack}
      actions={(
        <>
          <Failure message={error} />
          <GradientButton title="Continuar" disabled={!chosen} loading={busy} onPress={() => { void save(); }} />
          <Button title="Agora não" variant="ghost" disabled={busy} onPress={onNext} />
        </>
      )}
    >
      <View accessibilityRole="radiogroup" accessibilityLabel="Para que você mais vai usar o app?" style={styles.options}>
        {PURPOSES.map(({ value, title, detail }) => {
          const selected = chosen === value;
          return (
            <Pressable
              key={value} onPress={() => setDraft(value)}
              accessibilityRole="radio" accessibilityLabel={title} accessibilityHint={detail} aria-checked={selected}
              style={({ pressed }) => [
                styles.option,
                { backgroundColor: selected ? colors.accentSoft : colors.systemBackground, borderColor: selected ? colors.accent : colors.controlBorder },
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.grow}>
                <Text style={[type.headline, { color: colors.label }]}>{title}</Text>
                <Text style={[type.callout, { color: colors.secondaryLabel }]}>{detail}</Text>
              </View>
              {/* O espaço fica reservado: escolher não pode refazer as linhas do texto. */}
              <View style={styles.mark}>{selected && <Icon name="check-circle" size={26} color={colors.accent} />}</View>
            </Pressable>
          );
        })}
      </View>
    </StepFrame>
  );
}

// ---------------------------------------------------------------- Rotina

/** O aparelho recusou os avisos? Sem isso, a falha é outra e a mensagem vai para a tela. */
async function orBlocked(task: () => Promise<void>, onBlocked: () => void): Promise<boolean> {
  try {
    await task();
    return true;
  } catch (error) {
    if ((await getReminderState()).permission) throw error;
    onBlocked();
    return false;
  }
}

const PERIODS = [
  { period: "morning", label: "Medir de manhã", detail: "Antes do café e dos remédios" },
  { period: "evening", label: "Medir à noite", detail: "Em repouso, antes do jantar ou de dormir" },
] as const;

export function MeasureStep({ position, onBack, onNext, onSaved }: StepProps & { onSaved: (settings: AlertSettings) => void }) {
  const [settings, setSettings] = useState<AlertSettings | null>(null);
  const [draft, setDraft] = useState<Record<"morning" | "evening", { enabled: boolean; time: string }> | null>(null);
  const [errors, setErrors] = useState<{ morning?: string; evening?: string }>({});
  const [blocked, setBlocked] = useState(false);
  const [run, busy, error] = useAction();

  useEffect(() => {
    let current = true;
    void run(async () => {
      const saved = await getAlertSettings();
      if (!current) return;
      // Nada ligado ainda: sugere os dois. Só vale se a pessoa tocar em "Ligar lembretes".
      const none = !saved.morning.enabled && !saved.evening.enabled;
      const toDraft = (alert: AlertSettings["morning"]) => ({ enabled: none || alert.enabled, time: formatTime(alert) });
      setSettings(saved);
      setDraft({ morning: toDraft(saved.morning), evening: toDraft(saved.evening) });
    });
    return () => { current = false; };
    // Só ao abrir o passo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const change = (period: "morning" | "evening", next: { enabled?: boolean; time?: string }) => {
    setDraft(current => current && { ...current, [period]: { ...current[period], ...next } });
    setErrors({});
    setBlocked(false);
  };
  const any = !!draft && (draft.morning.enabled || draft.evening.enabled);
  const save = () => run(async () => {
    if (!settings || !draft) return onNext();
    const read = (period: "morning" | "evening") => {
      const { enabled, time } = draft[period];
      // Um horário pela metade em um aviso desligado não pode segurar a pessoa aqui.
      const at = readTime(time) ?? (enabled ? null : settings[period]);
      return at && { enabled, hour: at.hour, minute: at.minute };
    };
    const [morning, evening] = [read("morning"), read("evening")];
    if (!morning || !evening) {
      setErrors({ morning: morning ? undefined : TIME_ERROR, evening: evening ? undefined : TIME_ERROR });
      return;
    }
    if (await orBlocked(async () => { onSaved(await saveAlertSettings({ morning, evening })); }, () => setBlocked(true))) onNext();
  });

  return (
    <StepFrame
      title="Lembretes para medir" intro="Medir sempre nos mesmos horários ajuda o médico a comparar. De manhã, meça antes do remédio e do café."
      position={position} onBack={onBack}
      actions={(
        <>
          {blocked && <BlockedNotice message="Os lembretes ainda não foram ligados. Permita as notificações do PressãoViva e tente de novo, ou siga sem eles." onChange={() => setBlocked(false)} />}
          <Failure message={error} />
          <GradientButton title={any ? "Ligar lembretes" : "Continuar"} loading={busy} onPress={() => { void save(); }} />
          <Button title="Agora não" variant="ghost" disabled={busy} onPress={onNext} />
        </>
      )}
    >
      <View style={styles.list}>
        {draft && PERIODS.map(({ period, label, detail }) => (
          <View key={period} style={styles.group}>
            <SwitchRow label={label} description={detail} value={draft[period].enabled} disabled={busy} onValueChange={enabled => change(period, { enabled })} />
            {draft[period].enabled && (
              <Field
                label={period === "morning" ? "Horário da manhã" : "Horário da noite"} value={draft[period].time} error={errors[period]} placeholder="hh:mm"
                onChangeText={text => change(period, { time: maskTime(text, draft[period].time) })}
                keyboardType="number-pad" selectTextOnFocus maxLength={5} autoComplete="off"
              />
            )}
          </View>
        ))}
      </View>
    </StepFrame>
  );
}

const SHORTCUTS = ["08:00", "12:00", "20:00"];

export function MedicationStep(props: StepProps) {
  // O que já está no banco manda: voltar, reabrir o app ou entrar em uma conta nunca cadastra de novo.
  const count = useAppStore(state => state.reminders.length);
  return count > 0 ? <SavedMedications {...props} /> : <NewMedication {...props} />;
}

function SavedMedications({ position, onBack, onNext }: StepProps) {
  const colors = useAppColors();
  const type = useType();
  const reminders = useAppStore(state => state.reminders);
  return (
    <StepFrame
      title="Seus remédios" intro="Para incluir outros ou mudar um horário, use a aba Remédios."
      position={position} onBack={onBack}
      actions={<GradientButton title="Continuar" onPress={onNext} />}
    >
      <View style={styles.list}>
        {reminders.map(reminder => (
          <View key={reminder.id} accessible style={styles.line}>
            <Icon name="check-circle" size={24} color={colors.success.text} />
            <View style={styles.grow}>
              <Text style={[type.headline, { color: colors.label }]}>{reminder.name}</Text>
              <Text style={[type.callout, { color: colors.secondaryLabel }]}>
                {formatTime(reminder)}{reminder.enabled ? "" : ", sem aviso"}
              </Text>
            </View>
          </View>
        ))}
      </View>
    </StepFrame>
  );
}

function NewMedication({ position, onBack, onNext }: StepProps) {
  const colors = useAppColors();
  const type = useType();
  const [name, setName] = useState("");
  const [time, setTime] = useState("");
  const [errors, setErrors] = useState<{ name?: string; time?: string }>({});
  const [blocked, setBlocked] = useState(false);
  const [run, busy, error] = useAction();

  const edit = (task: () => void) => {
    task();
    setErrors({});
    setBlocked(false);
  };
  const save = (enabled: boolean) => run(async () => {
    const clean = name.trim().replace(/\s+/g, " ");
    const at = readTime(time);
    if (!clean || !at) {
      setErrors({ name: clean ? undefined : "Digite o nome do remédio.", time: at ? undefined : TIME_ERROR });
      return;
    }
    const store = useAppStore.getState();
    // Pode ter chegado da conta com o formulário aberto.
    const exists = store.reminders.some(item => comparableName(item.name) === comparableName(clean) && item.hour === at.hour && item.minute === at.minute);
    if (exists || await orBlocked(() => store.saveReminder({ name: clean, ...at, enabled }), () => setBlocked(true))) onNext();
  });

  return (
    <StepFrame
      title="Toma algum remédio todos os dias?" intro="Cadastre um agora, e o app avisa na hora. Os outros você inclui depois, na aba Remédios."
      position={position} onBack={onBack}
      actions={(
        <>
          {blocked && (
            <BlockedNotice message="O remédio ainda não foi salvo. Permita as notificações do PressãoViva e salve de novo, ou guarde o remédio sem aviso." onChange={() => setBlocked(false)}>
              <Button title="Salvar sem aviso" variant="ghost" disabled={busy} onPress={() => { void save(false); }} />
            </BlockedNotice>
          )}
          <Failure message={error} />
          <GradientButton title="Salvar remédio" loading={busy} onPress={() => { void save(true); }} />
          <Button title="Agora não" variant="ghost" disabled={busy} onPress={onNext} />
        </>
      )}
    >
      <Field label="Nome do remédio" value={name} error={errors.name} onChangeText={text => edit(() => setName(text))} maxLength={100} autoCapitalize="sentences" autoComplete="off" />
      <View style={styles.group}>
        <Field
          label="Horário" value={time} error={errors.time} placeholder="hh:mm" onChangeText={text => edit(() => setTime(maskTime(text, time)))}
          keyboardType="number-pad" selectTextOnFocus maxLength={5} autoComplete="off"
        />
        <View accessibilityRole="radiogroup" accessibilityLabel="Horários comuns" style={styles.chips}>
          {SHORTCUTS.map(value => <Chip key={value} label={value} selected={time === value} onPress={() => edit(() => setTime(value))} />)}
        </View>
        <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
          Use o horário da sua receita. Em caso de dúvida, pergunte ao médico ou farmacêutico.
        </Text>
      </View>
    </StepFrame>
  );
}

// ---------------------------------------------------------------- Avisos e fim

export function AlertsStep({ position, onBack, onNext }: StepProps) {
  return (
    <StepFrame
      title="Os avisos vão tocar?" intro="Confira se este aparelho deixa o PressãoViva avisar na hora certa."
      position={position} onBack={onBack}
      actions={<GradientButton title="Continuar" onPress={onNext} />}
    >
      <AlarmCheck />
    </StepFrame>
  );
}

const LAST: Record<Purpose, { title: string; href: Href | null }> = {
  pressure: { title: "Medir agora", href: "/new-reading" },
  medication: { title: "Ver o dia de hoje", href: null },
  // A própria tela da semana pergunta: começar hoje ou amanhã de manhã.
  appointment: { title: "Começar a semana guiada", href: "/week" },
};

export function HowToStep({ position, onBack, onFinish }: Omit<StepProps, "onNext"> & { onFinish: (href: Href | null) => void }) {
  const purpose = useAppStore(state => state.about.purpose);
  const { title, href } = LAST[purpose ?? "pressure"];
  return (
    <StepFrame
      title="Como medir direito" intro="Você encontra isto de novo em Ajustes."
      position={position} onBack={onBack}
      actions={(
        <>
          <GradientButton title={title} onPress={() => onFinish(href)} />
          {href && <Button title="Ver o dia de hoje" variant="ghost" onPress={() => onFinish(null)} />}
        </>
      )}
    >
      <HowToSteps />
    </StepFrame>
  );
}

const styles = StyleSheet.create({
  waiting: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md, padding: spacing.lg },
  centered: { textAlign: "center" },
  list: { gap: spacing.lg },
  line: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  disc: { width: 48, height: 48, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  grow: { flex: 1 },
  group: { gap: spacing.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  options: { gap: spacing.md },
  option: { flexDirection: "row", alignItems: "center", gap: spacing.md, borderWidth: 1.5, borderRadius: radius.md, padding: spacing.lg },
  mark: { width: 26 },
  pressed: { opacity: 0.75 },
});
