# HDFull para Kino

Plugin de [Kino](https://kinotvapp.github.io/kino-plugins/) con películas y series de HDFull que se ven
sin captcha: solo copias en Vidmoly, Streamtape, Mixdrop, Vidoza y Gamovideo. Las copias en servidores
con captcha (Powvideo, Streamplay, Waaw) no se muestran.

- **Catálogo que se actualiza solo:** la primera vez descargas el catálogo (un toque) y queda en el
  aparato; de ahí en adelante se refresca por deltas en segundo plano, sin reinstalar el plugin.
- **Pantalla propia:** un hero con slides, tabs de Películas y Series, y un icono de búsqueda que
  abre el buscador de Kino con HDFull como fuente.
- Títulos, pósters, resúmenes y nombres de episodios salen de TMDB, a través de Kino.
- Idioma preferido en los ajustes: castellano, latino o subtitulado. Las demás copias quedan en el menú Servidor.
- Si una copia ya no existe en el servidor, el plugin la descarta al vuelo; un título sin copias vivas sale de las listas.

## Instalar

En Kino: **Plugins ▸ Agregar plugins** y busca «HDFull», o toca **+** (en la TV, **Ajustes ▸ Plugins ▸ +**) y escribe:

```
xuper-plugin/kino-plugin-hdfull
```

Necesita el plugin **Kino Resolver** (`xuper-plugin/kino-plugin-kino-resolver`), que abre los servidores de video: mientras falte,
la pantalla muestra el botón para instalarlo y no reproduce nada.
