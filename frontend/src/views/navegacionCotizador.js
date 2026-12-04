// Estado compartido entre el cotizador y la cotización de viguetas.
// Evita que ambas vistas se importen entre sí (dependencia circular).
export const navegacion = {
  /** Pestaña que abre el cotizador la próxima vez: 'nueva' o 'historial'. */
  vista: 'nueva',
  /** Datos para precargar la cotización de viguetas (recotizar). */
  borradorVigueta: null,
  /** Pedido a abrir al entrar a Pedidos y cobros (recién solicitado). */
  pedidoAbrir: null,
  /** Producto a consultar al entrar al Kardex (desde Productos). */
  kardexProducto: null,
};
