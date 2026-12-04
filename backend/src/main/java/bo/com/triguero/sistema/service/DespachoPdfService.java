package bo.com.triguero.sistema.service;

import static bo.com.triguero.sistema.service.CotizacionPdfService.ACENTO;
import static bo.com.triguero.sistema.service.CotizacionPdfService.FECHA;
import static bo.com.triguero.sistema.service.CotizacionPdfService.FECHA_HORA;
import static bo.com.triguero.sistema.service.CotizacionPdfService.FONDO;
import static bo.com.triguero.sistema.service.CotizacionPdfService.F_CAB;
import static bo.com.triguero.sistema.service.CotizacionPdfService.F_MARCA;
import static bo.com.triguero.sistema.service.CotizacionPdfService.F_NEGRITA;
import static bo.com.triguero.sistema.service.CotizacionPdfService.F_NORMAL;
import static bo.com.triguero.sistema.service.CotizacionPdfService.F_SUAVE;
import static bo.com.triguero.sistema.service.CotizacionPdfService.F_TITULO;
import static bo.com.triguero.sistema.service.CotizacionPdfService.LINEA;
import static bo.com.triguero.sistema.service.CotizacionPdfService.TINTA;
import static bo.com.triguero.sistema.service.CotizacionPdfService.celda;
import static bo.com.triguero.sistema.service.CotizacionPdfService.fila;
import static bo.com.triguero.sistema.service.CotizacionPdfService.numero;
import static bo.com.triguero.sistema.service.CotizacionPdfService.par;
import static bo.com.triguero.sistema.service.CotizacionPdfService.separador;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.time.LocalDateTime;
import java.util.Map;

import org.springframework.stereotype.Service;

import com.lowagie.text.Document;
import com.lowagie.text.Element;
import com.lowagie.text.Font;
import com.lowagie.text.PageSize;
import com.lowagie.text.Paragraph;
import com.lowagie.text.Phrase;
import com.lowagie.text.Rectangle;
import com.lowagie.text.pdf.PdfPCell;
import com.lowagie.text.pdf.PdfPTable;
import com.lowagie.text.pdf.PdfWriter;

import bo.com.triguero.sistema.service.DespachoService.DespachoDetalle;
import bo.com.triguero.sistema.service.DespachoService.ItemDespacho;

/**
 * Orden de despacho en PDF: dos ejemplares iguales (uno para almacen y otro para
 * el chofer), con cantidades y datos del cliente, sin precios. Cada ejemplar
 * lleva el nombre de quien imprimio la orden y la fecha de impresion.
 */
@Service
public class DespachoPdfService {

    private static final String[] EJEMPLARES = {"ORIGINAL · ALMACÉN", "COPIA · CHOFER"};
    private static final Map<String, String> ESTADOS = Map.of("PROGRAMADO", "Programado", "EN_RUTA", "En ruta",
        "ENTREGADO", "Entregado", "CANCELADO", "Cancelado");
    private static final Font F_EJEMPLAR = new Font(Font.HELVETICA, 8.5f, Font.BOLD, Color.WHITE);
    private static final Font F_CANT = new Font(Font.HELVETICA, 11, Font.BOLD, TINTA);

    public byte[] generar(DespachoDetalle d, String impresoPor, LocalDateTime cuando) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Document doc = new Document(PageSize.LETTER, 48, 48, 40, 40);
        PdfWriter.getInstance(doc, out);
        doc.addTitle("Orden de despacho " + d.nroPedido());
        doc.addCreator("Distribuidora Triguero");
        doc.open();
        for (int i = 0; i < EJEMPLARES.length; i++) {
            if (i > 0) {
                doc.newPage();
            }
            ejemplar(doc, d, EJEMPLARES[i], impresoPor, cuando);
        }
        doc.close();
        return out.toByteArray();
    }

    private void ejemplar(Document doc, DespachoDetalle d, String ejemplar, String impresoPor, LocalDateTime cuando) {
        // Encabezado: empresa a la izquierda; titulo, numero y ejemplar a la derecha.
        PdfPTable cab = new PdfPTable(new float[] {1.2f, 1f});
        cab.setWidthPercentage(100);
        PdfPCell emp = celda(null, Rectangle.NO_BORDER);
        emp.addElement(new Paragraph("Distribuidora Triguero", F_MARCA));
        emp.addElement(new Paragraph("Materiales de construcción · El Alto, La Paz", F_SUAVE));
        cab.addCell(emp);
        PdfPCell der = celda(null, Rectangle.NO_BORDER);
        Paragraph t = new Paragraph("ORDEN DE DESPACHO", F_TITULO);
        t.setAlignment(Element.ALIGN_RIGHT);
        der.addElement(t);
        Paragraph nro = new Paragraph(d.nroPedido(), F_NEGRITA);
        nro.setAlignment(Element.ALIGN_RIGHT);
        der.addElement(nro);
        PdfPTable marca = new PdfPTable(1);
        marca.setHorizontalAlignment(Element.ALIGN_RIGHT);
        marca.setTotalWidth(130);
        marca.setLockedWidth(true);
        PdfPCell m = new PdfPCell(new Phrase(ejemplar, F_EJEMPLAR));
        m.setBackgroundColor(ACENTO);
        m.setBorder(Rectangle.NO_BORDER);
        m.setHorizontalAlignment(Element.ALIGN_CENTER);
        m.setPadding(4);
        marca.addCell(m);
        marca.setSpacingBefore(4);
        der.addElement(marca);
        cab.addCell(der);
        doc.add(cab);
        doc.add(separador());

        // Datos de la entrega y del cliente.
        var c = d.cliente();
        PdfPTable datos = new PdfPTable(new float[] {1f, 1f});
        datos.setWidthPercentage(100);
        datos.setSpacingBefore(10);
        datos.addCell(par("Cliente", c.nombre()));
        datos.addCell(par("Fecha de entrega", d.fechaProgramada().format(FECHA)));
        datos.addCell(par("CI / NIT", texto(c.ciNit())));
        datos.addCell(par("Vehículo", texto(d.vehiculo())));
        datos.addCell(par("Teléfono", texto(c.telefono())));
        datos.addCell(par("Estado", ESTADOS.getOrDefault(d.estado(), d.estado())));
        datos.addCell(par("Dirección", texto(c.direccion())));
        datos.addCell(par("Entregar en", d.destino()));
        if (d.observacion() != null && !d.observacion().isBlank()) {
            PdfPCell obs = par("Observación", d.observacion());
            obs.setColspan(2);
            datos.addCell(obs);
        }
        doc.add(datos);

        // Material a despachar (sin precios).
        PdfPTable tb = new PdfPTable(new float[] {0.35f, 2.4f, 2.2f, 0.9f, 0.6f, 0.8f});
        tb.setWidthPercentage(100);
        tb.setSpacingBefore(12);
        tb.setHeaderRows(1);
        for (String h : new String[] {"#", "MATERIAL", "DETALLE", "CANTIDAD", "UNID.", "CARGADO"}) {
            PdfPCell hc = new PdfPCell(new Phrase(h, F_CAB));
            hc.setBackgroundColor(FONDO);
            hc.setBorder(Rectangle.BOTTOM);
            hc.setBorderColor(LINEA);
            hc.setPadding(6);
            hc.setHorizontalAlignment("CANTIDAD".equals(h) ? Element.ALIGN_RIGHT
                : "CARGADO".equals(h) ? Element.ALIGN_CENTER : Element.ALIGN_LEFT);
            tb.addCell(hc);
        }
        int n = 1;
        for (ItemDespacho i : d.items()) {
            tb.addCell(fila(String.valueOf(n++), Element.ALIGN_LEFT, F_SUAVE));
            PdfPCell mat = fila(null, Element.ALIGN_LEFT, F_NORMAL);
            mat.addElement(new Paragraph(i.descripcion(), F_NEGRITA));
            if (i.codigo() != null) {
                mat.addElement(new Paragraph(i.codigo(), F_SUAVE));
            }
            tb.addCell(mat);
            tb.addCell(fila(texto(i.detalle(), ""), Element.ALIGN_LEFT, F_NORMAL));
            tb.addCell(fila(numero(i.cantidad(), "#,##0.##"), Element.ALIGN_RIGHT, F_CANT));
            tb.addCell(fila(texto(i.unidad(), ""), Element.ALIGN_LEFT, F_NORMAL));
            tb.addCell(casilla());
        }
        doc.add(tb);
        Paragraph total = new Paragraph(d.items().size() + (d.items().size() == 1 ? " ítem" : " ítems")
            + " · Verifique las cantidades al cargar y al entregar.", F_SUAVE);
        total.setSpacingBefore(6);
        doc.add(total);

        // Firmas: tres lineas separadas por columnas vacias.
        PdfPTable firmas = new PdfPTable(new float[] {1f, 0.15f, 1f, 0.15f, 1f});
        firmas.setWidthPercentage(100);
        firmas.setSpacingBefore(54);
        String[] etiquetas = {"Despachado por (almacén)", "Chofer", "Recibido conforme (nombre y CI)"};
        for (int k = 0; k < etiquetas.length; k++) {
            if (k > 0) {
                firmas.addCell(celda(null, Rectangle.NO_BORDER));
            }
            PdfPCell fc = new PdfPCell(new Phrase(etiquetas[k], F_SUAVE));
            fc.setBorder(Rectangle.TOP);
            fc.setBorderColor(TINTA);
            fc.setHorizontalAlignment(Element.ALIGN_CENTER);
            fc.setPaddingTop(4);
            firmas.addCell(fc);
        }
        doc.add(firmas);

        // Quien imprimio: se toma del usuario de la sesion (no se escribe a mano).
        Paragraph pie = new Paragraph("Impreso por: " + impresoPor + " · " + cuando.format(FECHA_HORA)
            + " · " + ejemplar, F_SUAVE);
        pie.setSpacingBefore(28);
        doc.add(pie);
    }

    private static PdfPCell casilla() {
        PdfPTable caja = new PdfPTable(1);
        caja.setTotalWidth(14);
        caja.setLockedWidth(true);
        PdfPCell b = new PdfPCell();
        b.setFixedHeight(14);
        b.setBorderColor(TINTA);
        caja.addCell(b);
        PdfPCell c = fila(null, Element.ALIGN_CENTER, F_NORMAL);
        c.addElement(caja);
        return c;
    }

    private static String texto(String s) {
        return texto(s, "—");
    }

    private static String texto(String s, String vacio) {
        return s == null || s.isBlank() ? vacio : s;
    }
}
