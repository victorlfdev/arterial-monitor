#!/usr/bin/env python3
"""Testes de uso em um aparelho Android, pelo adb, sempre no app "PressãoViva Teste".

Nunca toca no app de verdade: só age com o app de teste na frente. Uso em README.md, "Testar em um aparelho".
"""
import argparse
import datetime
import os
import re
import shutil
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

PACKAGE = "com.pressaoarterial.app.teste"
SCHEME = "pressaoarterialteste"
MOBILE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.path.expanduser(os.environ.get("PRESSAOVIVA_TESTE_DIR", "~/.cache/pressaoviva-teste"))
SDK = os.environ.get("ANDROID_HOME", os.path.expanduser("~/Android/Sdk"))
ADB = shutil.which("adb") or os.path.join(SDK, "platform-tools", "adb")
APK = os.path.join(WORK, "mobile/android/app/build/outputs/apk/release/app-release.apk")


def adb(*args, binary=False):
    result = subprocess.run([ADB, *args], capture_output=True)
    # Pelo Wi-Fi, a conexão cai por um instante ao bloquear a tela.
    for _ in range(10):
        if not re.search(rb"no devices|device offline|device '.*' not found", result.stderr):
            break
        time.sleep(1)
        result = subprocess.run([ADB, *args], capture_output=True)
    else:
        sys.exit("Nenhum aparelho conectado. Confira com: adb devices")
    return result.stdout if binary else result.stdout.decode(errors="replace")


def shell(command):
    return adb("shell", command)


# ---------------------------------------------------------------- Tela

class Node:
    def __init__(self, attributes):
        self.text = attributes["text"]
        self.label = attributes["text"] or attributes["content-desc"]
        self.words = (attributes["text"], attributes["content-desc"])
        self.package = attributes["package"]
        self.field = attributes["class"].endswith("EditText")
        self.clickable = attributes["clickable"] == "true"
        self.checked = attributes["checked"] == "true"
        self.left, self.top, self.right, self.bottom = map(int, re.findall(r"-?\d+", attributes["bounds"]))

    def __str__(self):
        kind = "campo" if self.field else "botão" if self.clickable else "texto"
        return f"{kind:5} {'[x]' if self.checked else '   '} {self.label[:110]!r}"


def screen():
    """Tudo o que está na tela, em uma só chamada: é a parte lenta de cada passo."""
    for _ in range(3):
        text = shell("uiautomator dump /sdcard/pv-teste.xml >/dev/null 2>&1; cat /sdcard/pv-teste.xml; rm -f /sdcard/pv-teste.xml")
        if text.startswith("<?xml"):
            nodes = [Node(item.attrib) for item in ET.fromstring(text).iter("node")]
            if not any(node.package == PACKAGE for node in nodes):
                sys.exit("O app de teste não está na frente: parei para não tocar em outro app.")
            return nodes
        time.sleep(0.5)
    sys.exit("Não consegui ler a tela. O aparelho está ligado, desbloqueado e conectado?")


def bottom_edge():
    """Abaixo disto fica a barra do sistema: um toque ali sairia do app."""
    height = int(re.findall(r"x(\d+)", shell("wm size"))[-1])
    return int(height * 0.94)


def find(pattern, field=False):
    """O item com o texto (expressão regular), rolando a tela até ele. Botões e campos vêm antes de textos."""
    limit = bottom_edge()
    for _ in range(8):
        nodes = [node for node in screen() if node.package == PACKAGE and (node.field or not field)]
        hits = [node for node in nodes if any(re.search(pattern, word) for word in node.words)]
        hits = [node for node in hits if node.bottom <= limit and node.bottom - node.top > 40]
        if hits:
            return sorted(hits, key=lambda node: not node.clickable)[0]
        shell(f"input swipe 500 {int(limit * 0.7)} 500 {int(limit * 0.45)} 300")
        time.sleep(0.5)
    sys.exit(f"Não achei {pattern!r} na tela.")


def tap(pattern, field=False):
    node = find(pattern, field)
    shell(f"input tap {(node.left + node.right) // 2} {(node.top + node.bottom) // 2}")
    print(time.strftime("%T"), "toquei em", repr(node.label), flush=True)
    time.sleep(0.6)
    return node


def write(pattern, value):
    """Troca o conteúdo de um campo. O adb só digita letras sem acento."""
    node = tap(pattern, field=True)
    shell("input keyevent 123 " + "67 " * max(2, len(node.text)))
    shell("input text '" + value.replace(" ", "%s") + "'")
    shell("input keyevent 111")  # Fecha o teclado, que cobriria os botões.
    time.sleep(0.5)


def open_route(route):
    shell(f"am start -a android.intent.action.VIEW -d {SCHEME}://{route} {PACKAGE}")
    time.sleep(1.5)


def photo(path):
    with open(path, "wb") as file:
        file.write(adb("exec-out", "screencap", "-p", binary=True))
    print("foto em", path)


# ---------------------------------------------------------------- Roteiros

def build(clean):
    """Compila em uma cópia, fora do repositório. A segunda vez aproveita a primeira."""
    os.makedirs(WORK, exist_ok=True)
    copy = os.path.join(WORK, "mobile")
    subprocess.run(["rsync", "-a", "--delete", "--exclude=/android", "--exclude=/ios", "--exclude=/.expo", "--exclude=/modules/*/android/build",
                    MOBILE + "/", copy + "/"], check=True)
    env = {**os.environ, "APP_VARIANT": "teste", "CI": "1", "ANDROID_HOME": SDK}
    android = os.path.join(copy, "android")
    if clean and os.path.isdir(android):
        shutil.rmtree(android)
    if not os.path.isdir(android):
        subprocess.run(["npx", "expo", "prebuild", "--platform", "android", "--no-install"], cwd=copy, env=env, check=True)
        gradle = os.path.join(android, "app/build.gradle")
        with open(gradle) as file:
            text = file.read()
        # Deixa ler os arquivos do app de teste com `run-as`. O nome da variante não muda, e o JavaScript continua embutido.
        head, tail = text.split("buildTypes {", 1)
        with open(gradle, "w") as file:
            file.write(head + "buildTypes {" + tail.replace("release {", "release {\n            debuggable true", 1))
    abi = shell("getprop ro.product.cpu.abi").strip() or "arm64-v8a"
    subprocess.run(["./gradlew", "-q", ":app:assembleRelease", f"-PreactNativeArchitectures={abi}"], cwd=android, env=env, check=True)
    print(APK)


def install():
    print(adb("install", "-r", APK).strip())
    shell(f"pm grant {PACKAGE} android.permission.POST_NOTIFICATIONS")


def reset():
    """Zera só o app de teste e passa pela primeira abertura."""
    shell(f"pm clear {PACKAGE}")
    shell(f"pm grant {PACKAGE} android.permission.POST_NOTIFICATIONS")
    shell(f"am start -n {PACKAGE}/.MainActivity")
    time.sleep(4)
    tap("^Usar sem conta$")
    write("Como quer ser chamado", "Teste")
    tap("^Continuar$")
    tap("^Lembrar dos remédios$")
    tap("^Continuar$")
    tap("^Agora não$")
    tap("^Agora não$")
    tap("^Ver o dia de hoje$")


def medication(name, at, dose):
    if at.startswith("+"):
        at = (datetime.datetime.now() + datetime.timedelta(minutes=int(at[1:]))).strftime("%H:%M")
    hour, minute = at.split(":")
    open_route("remedio")
    write("Escreva o nome|nome do remédio", name)
    tap("^Continuar$")
    tap("^Outro horário$")
    write("^08$", hour)
    write("^00$", minute)
    tap("^Continuar$")
    if dose:
        tap("^Mais opções")
        write("comprimido|[Dd]ose", dose)
    tap("^Salvar$")
    print("toca às", at)


def sound(seconds):
    """Diz quando o app de teste começa e para de tocar: SONIFICATION é o alarme, SPEECH é a voz."""
    uid = re.search(r"uid:(\d+)", shell(f"pm list packages -U {PACKAGE}")).group(1)
    end, last = time.time() + seconds, None
    while time.time() < end:
        dump = shell(f"dumpsys audio | grep AudioPlaybackConfiguration | grep 'u/pid:{uid}/'")
        playing = sorted({kind.replace("CONTENT_TYPE_", "") for state, kind in re.findall(r"state:(\w+).*?content=(\w+)", dump) if state == "started"})
        if playing != last:
            print(time.strftime("%T"), " + ".join(playing) or "silêncio", flush=True)
            last = playing
        time.sleep(0.3)


def main():
    parser = argparse.ArgumentParser(description="Testes de uso no app PressãoViva Teste.")
    commands = parser.add_subparsers(dest="command", required=True)
    item = commands.add_parser("compilar", help="gera o APK de teste em uma cópia fora do repositório")
    item.add_argument("--limpo", action="store_true", help="refaz o projeto Android: use se mudou app.json ou uma dependência nativa")
    commands.add_parser("instalar", help="instala o APK de teste e libera os avisos")
    commands.add_parser("zerar", help="apaga os dados do app de teste e passa pela primeira abertura")
    commands.add_parser("ver", help="lista o que está na tela")
    commands.add_parser("tocar", help="toca em um ou mais itens, em ordem").add_argument("textos", nargs="+")
    item = commands.add_parser("escrever", help="troca o conteúdo de um campo")
    item.add_argument("campo")
    item.add_argument("valor")
    commands.add_parser("abrir", help="abre uma rota do app, como alertas ou remedio").add_argument("rota")
    commands.add_parser("foto", help="grava uma imagem da tela").add_argument("arquivo")
    item = commands.add_parser("remedio", help="cadastra um remédio com alarme")
    item.add_argument("nome")
    item.add_argument("hora", help="HH:MM, ou +N para daqui a N minutos")
    item.add_argument("dose", nargs="?")
    commands.add_parser("som", help="acompanha o alarme e a voz").add_argument("segundos", type=float)
    args = parser.parse_args()
    if args.command == "compilar":
        build(args.limpo)
    elif args.command == "instalar":
        install()
    elif args.command == "zerar":
        reset()
    elif args.command == "ver":
        print(*[node for node in screen() if node.label], sep="\n")
    elif args.command == "tocar":
        for text in args.textos:
            tap(text)
    elif args.command == "escrever":
        write(args.campo, args.valor)
    elif args.command == "abrir":
        open_route(args.rota)
    elif args.command == "foto":
        photo(args.arquivo)
    elif args.command == "remedio":
        medication(args.nome, args.hora, args.dose)
    elif args.command == "som":
        sound(args.segundos)


if __name__ == "__main__":
    main()
