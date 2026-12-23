# Prova dell'Etruria a quattro altezze

Scena WebGL2 a parte, non collegata al gioco: serve a decidere l'aspetto (regione, lontano, medio, vicino).
Il rilievo è disegnato a mano da coordinate note; il dettaglio di Tarquinia è inventato [Ipotesi].

```
cd prova-etruria
python3 impacca.py    # modelli del gioco -> pagina/modelli.json (serve numpy, Pillow con webp)
python3 mondo.py      # rilievo, campi, villaggi -> pagina/mondo.json (serve anche scipy)
cp ../public/terreno/prato.jpg pagina/ && cp ../assets-src/texture_cc0/legno_col.jpg pagina/legno.jpg
python3 -m http.server -d pagina
```

I due json (14 MB) non stanno nel repository: si rifanno con i comandi sopra.
