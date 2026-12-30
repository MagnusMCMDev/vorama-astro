# Inventario de componentes

> Estado real a 2026-12-30. Las props están documentadas en el `interface Props` de cada archivo: es la fuente de verdad.

| Componente | Qué hace | Usado en |
|---|---|---|
| **layout/** `Header` | Cabecera fija, menú y botón «Reserva» | BaseLayout |
| `Footer` | Enlaces, dirección, email, redes y textos legales | BaseLayout |
| `BackToTop` | Botón «volver arriba» | BaseLayout |
| **sections/** `Section` | Contenedor de sección (fondo, ancho, `aria-label`) | todas las páginas |
| `PageHeader` | Título de página interior | todas menos la portada |
| `IconBox` | Icono + título + texto, opcionalmente enlace | portada, contacto, servicios |
| `ReservaCard` | Tarjeta con precio que abre la reserva de un servicio concreto | 3 páginas de masaje |
| `CardCTA` | Tarjeta con imagen y enlace | 3 páginas de masaje |
| `ImageCarousel` | Carrusel con pausa (WCAG 2.2.2) | páginas de servicio |
| `Reviews` | Reseñas de Google (JSON estático) | portada, regala |
| `AccordionFAQ` | Preguntas con `<details>` | faqs, sobre el masaje |
| `MapEmbed` | Mapa que solo se carga al pulsar | contacto |
| `LegalContent` | Texto legal desde Markdown | 3 páginas legales |
| `LegalText` | Tipografía de los textos legales | LegalContent, LegalDialog |
| **interactive/** `Dialog` | `<dialog>` accesible; se abre con `data-dialog="id"` | BookingDialog, LegalDialog |
| `LegalDialog` | Ventana que muestra los textos legales sin salir de la página; intercepta los enlaces a ellos | BaseLayout |
| `ContactForm` | Formulario de contacto y de vale regalo (`variant`) | contacto, regala |
| **booking/** `BookingDialog` | Diálogo y estilos del widget de reservas | BaseLayout |

Al añadir o quitar un componente, actualiza esta tabla.
