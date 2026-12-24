#!/usr/bin/env python3
"""Gera os ícones do app em assets/images. Mude o desenho aqui e rode: python3 assets/marca/gerar.py
Precisa do rsvg-convert (librsvg). Depois, compile o app de novo."""
import pathlib, subprocess

CORAL, PESSEGO, TEAL, CLARO = '#FF6B6B', '#F7B58B', '#2EC4B6', '#F4F6F6'
IMAGENS = pathlib.Path(__file__).resolve().parent.parent / 'images'
CENTRO = (540, 498)  # meio do desenho, para centralizar em 512, 512

BRACO = 'M384 296V570Q384 700 514 700H722'
TUBO = 'M470 416H560Q652 416 652 470'


def simbolo(braco=PESSEGO, faixa=CORAL, ar=TEAL):
    return (f'<path d="{BRACO}" stroke="{braco}" stroke-width="172" stroke-linecap="round" fill="none"/>'
            f'<path d="{TUBO}" stroke="{ar}" stroke-width="46" fill="none"/>'
            f'<rect x="592" y="448" width="120" height="136" rx="60" fill="{ar}"/>'
            f'<rect x="272" y="318" width="224" height="204" rx="48" fill="{faixa}"/>')


def uma_cor():
    # Sem cor, um vão em volta da faixa a separa do braço.
    return ('<defs><mask id="vao" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024"><rect width="1024" height="1024" fill="#fff"/>'
            '<rect x="244" y="290" width="280" height="260" rx="70" fill="#000"/></mask></defs>'
            f'<g mask="url(#vao)">{simbolo("#fff", "none", "#fff")}</g>'
            '<rect x="272" y="318" width="224" height="204" rx="48" fill="#fff"/>')


def grava(nome, tamanho, desenho, escala, fundo=None):
    base = f'<rect width="1024" height="1024" fill="{fundo}"/>' if fundo else ''
    x, y = CENTRO
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">{base}'
           f'<g transform="translate(512 512) scale({escala}) translate({-x} {-y})">{desenho}</g></svg>')
    subprocess.run(['rsvg-convert', '-w', str(tamanho), '-h', str(tamanho), '-o', str(IMAGENS / nome)],
                   input=svg.encode(), check=True)


grava('icon.png', 1024, simbolo(), 1.15, CLARO)
grava('favicon.png', 48, simbolo(), 1.4, CLARO)
# O Android corta as bordas: o desenho fica no círculo central de 66/108.
grava('android-icon-foreground.png', 1024, simbolo(), 0.76)
grava('android-icon-monochrome.png', 1024, uma_cor(), 0.76)
grava('splash-icon.png', 1024, simbolo(), 1.15)
grava('notification-icon.png', 96, uma_cor(), 1.55)
