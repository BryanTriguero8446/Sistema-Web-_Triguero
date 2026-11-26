// Datos de demostración del panel principal.
// Solo se usan en desarrollo cuando el backend no responde o aún exige
// inicio de sesión (el login con JWT llega en el Sprint 1).

function iso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function panelDemo() {
  const hoy = new Date();
  const dias = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(hoy);
    d.setDate(hoy.getDate() - (6 - i));
    return d;
  });
  const totales = [9840, 12310, 7420, 15680, 11250, 6310, 8930];
  const lunes = new Date(hoy);
  lunes.setDate(hoy.getDate() - ((hoy.getDay() + 6) % 7) + 7);

  return {
    fecha: iso(hoy),
    ventasHoy: { cantidad: 14, total: 8930, utilidad: 1342.5 },
    ventasAyer: { cantidad: 11, total: 6310, utilidad: 905.2 },
    cuentasVencidas: { cantidad: 3, clientes: 2, saldo: 4870 },
    tipoCambio: { fecha: iso(hoy), valorCompra: 12.01, valorVenta: 12.08, fuente: 'BCB', valorAnterior: 12.03 },
    ventasUltimos7Dias: dias.map((d, i) => ({ fecha: iso(d), total: totales[i], utilidad: totales[i] * 0.15 })),
    alertasStock: [
      { idProducto: 4, codigo: 'FIE-12', nombre: 'Fierro corrugado 12 mm', unidad: 'bar', stockActual: 18, stockMinimo: 60 },
      { idProducto: 1, codigo: 'CEM-IP30', nombre: 'Cemento IP-30 SOBOCE', unidad: 'bol', stockActual: 42, stockMinimo: 100 },
      { idProducto: 9, codigo: 'EST-25', nombre: 'Estuco 25 kg', unidad: 'bol', stockActual: 15, stockMinimo: 20 },
    ],
    demandaProyectada: [
      { idProducto: 1, nombre: 'Cemento IP-30 SOBOCE', unidad: 'bol', periodoInicio: iso(lunes), cantidadProyectada: 320, limiteInferior: 270, limiteSuperior: 370, stockActual: 42 },
      { idProducto: 4, nombre: 'Fierro corrugado 12 mm', unidad: 'bar', periodoInicio: iso(lunes), cantidadProyectada: 140, limiteInferior: 110, limiteSuperior: 175, stockActual: 18 },
      { idProducto: 6, nombre: 'Vigueta pretensada 4 m', unidad: 'pza', periodoInicio: iso(lunes), cantidadProyectada: 60, limiteInferior: 45, limiteSuperior: 78, stockActual: 85 },
      { idProducto: 9, nombre: 'Estuco 25 kg', unidad: 'bol', periodoInicio: iso(lunes), cantidadProyectada: 35, limiteInferior: 24, limiteSuperior: 47, stockActual: 15 },
    ],
  };
}
