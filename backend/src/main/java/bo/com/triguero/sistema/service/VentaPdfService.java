package bo.com.triguero.sistema.service;

import static bo.com.triguero.sistema.service.CotizacionPdfService.FECHA;
import static bo.com.triguero.sistema.service.CotizacionPdfService.FECHA_HORA;
import static bo.com.triguero.sistema.service.CotizacionPdfService.FONDO;
import static bo.com.triguero.sistema.service.CotizacionPdfService.F_CAB;
import static bo.com.triguero.sistema.service.CotizacionPdfService.F_MARCA;
import static bo.com.triguero.sistema.service.CotizacionPdfService.F_NEGRITA;
import static bo.com.triguero.sistema.service.CotizacionPdfService.F_NORMAL;
import static bo.com.triguero.sistema.service.CotizacionPdfService.F_SUAVE;
import static bo.com.triguero.sistema.service.CotizacionPdfService.F_TITULO;
import static bo.com.triguero.sistema.service.CotizacionPdfService.F_TOTAL;
import static bo.com.triguero.sistema.service.CotizacionPdfService.LINEA;
import static bo.com.triguero.sistema.service.CotizacionPdfService.bs;
import static bo.com.triguero.sistema.service.CotizacionPdfService.celda;
import static bo.com.triguero.sistema.service.CotizacionPdfService.fila;
import static bo.com.triguero.sistema.service.CotizacionPdfService.numero;
import static bo.com.triguero.sistema.service.CotizacionPdfService.par;
import static bo.com.triguero.sistema.service.CotizacionPdfService.separador;

import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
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

import bo.com.triguero.sistema.service.VentaService.LineaVenta;
import bo.com.triguero.sistema.service.VentaService.VentaDetalle;

/** Nota de venta en PDF (sin costos ni utilidad). */
@Service
public class VentaPdfService {

    private static final Map<String, String> PAGO = Map.of("CONTADO", "Contado", "TRANSFERENCIA", "Transferencia",
        "CREDITO", "Crédito");
    private static final Map<String, String> CANAL = Map.of("MOSTRADOR", "Mostrador", "TELEFONO", "Teléfono",
        "WHATSAPP", "WhatsApp");
    private static final Font F_ANULADA = new Font(Font.HELVETICA, 12, Font.BOLD, new java.awt.Color(0xb3, 0x26, 0x1e));

    public byte[] generar(VentaDetalle d, String impresoPor, LocalDateTime cuando) {
        var v = d.venta();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Document doc = new Document(PageSize.LETTER, 48, 48, 40, 40);
        PdfWriter.getInstance(doc, out);
        doc.addTitle("Nota de venta " + v.nro());
        doc.addCreator("Distribuidora Triguero");
        doc.open();

        PdfPTable cab = new PdfPTable(new float[] {1.2f, 1f});
        cab.setWidthPercentage(100);
        PdfPCell emp = celda(null, Rectangle.NO_BORDER);
        emp.addElement(new Paragraph("Distribuidora Triguero", F_MARCA));
        emp.addElement(new Paragraph("Materiales de construcción · El Alto, La Paz", F_SUAVE));
        cab.addCell(emp);
        PdfPCell der = celda(null, Rectangle.NO_BORDER);
        Paragraph t = new Paragraph("NOTA DE VENTA", F_TITULO);
        t.setAlignment(Element.ALIGN_RIGHT);
        der.addElement(t);
        Paragraph nro = new Paragraph(v.nro(), F_NEGRITA);
        nro.setAlignment(Element.ALIGN_RIGHT);
        der.addElement(nro);
        if ("ANULADA".equals(v.estado())) {
            Paragraph an = new Paragraph("ANULADA", F_ANULADA);
            an.setAlignment(Element.ALIGN_RIGHT);
            der.addElement(an);
        }
        cab.addCell(der);
        doc.add(cab);
        doc.add(separador());

        PdfPTable datos = new PdfPTable(new float[] {1f, 1f});
        datos.setWidthPercentage(100);
        datos.setSpacingBefore(10);
        datos.addCell(par("Cliente", v.cliente()));
        datos.addCell(par("Fecha", v.fecha().format(FECHA_HORA)));
        datos.addCell(par("CI / NIT", texto(d.ciNit())));
        datos.addCell(par("Forma de pago", PAGO.getOrDefault(v.tipoPago(), v.tipoPago())));
        datos.addCell(par("Teléfono", texto(d.telefono())));
        datos.addCell(par("Canal", CANAL.getOrDefault(v.canal(), v.canal())));
        datos.addCell(par("Atendido por", texto(v.vendedor())));
        datos.addCell(par("Documento de origen", texto(v.origen())));
        doc.add(datos);

        PdfPTable tb = new PdfPTable(new float[] {0.35f, 3f, 0.9f, 0.6f, 1f, 1.1f});
        tb.setWidthPercentage(100);
        tb.setSpacingBefore(12);
        tb.setHeaderRows(1);
        for (String h : new String[] {"#", "PRODUCTO", "CANTIDAD", "UNID.", "P. UNIT.", "SUBTOTAL"}) {
            PdfPCell hc = new PdfPCell(new Phrase(h, F_CAB));
            hc.setBackgroundColor(FONDO);
            hc.setBorder(Rectangle.BOTTOM);
            hc.setBorderColor(LINEA);
            hc.setPadding(6);
            hc.setHorizontalAlignment(h.equals("#") || h.equals("PRODUCTO") || h.equals("UNID.")
                ? Element.ALIGN_LEFT : Element.ALIGN_RIGHT);
            tb.addCell(hc);
        }
        int n = 1;
        for (LineaVenta l : d.lineas()) {
            tb.addCell(fila(String.valueOf(n++), Element.ALIGN_LEFT, F_SUAVE));
            PdfPCell p = fila(null, Element.ALIGN_LEFT, F_NORMAL);
            p.addElement(new Paragraph(l.producto(), F_NEGRITA));
            p.addElement(new Paragraph(l.codigo(), F_SUAVE));
            tb.addCell(p);
            tb.addCell(fila(numero(l.cantidad(), "#,##0.##"), Element.ALIGN_RIGHT, F_NORMAL));
            tb.addCell(fila(l.unidad(), Element.ALIGN_LEFT, F_NORMAL));
            tb.addCell(fila(bs(l.precioUnitario()), Element.ALIGN_RIGHT, F_NORMAL));
            tb.addCell(fila(bs(l.subtotal()), Element.ALIGN_RIGHT, F_NORMAL));
        }
        if (d.lineas().isEmpty()) {
            PdfPCell u = fila(null, Element.ALIGN_LEFT, F_NORMAL);
            u.setColspan(5);
            u.addElement(new Paragraph("Viguetas y complementos prefabricados según " + texto(v.origen()), F_NEGRITA));
            tb.addCell(fila("1", Element.ALIGN_LEFT, F_SUAVE));
            tb.addCell(u);
        }
        doc.add(tb);

        PdfPTable tot = new PdfPTable(new float[] {3f, 1.2f});
        tot.setWidthPercentage(55);
        tot.setHorizontalAlignment(Element.ALIGN_RIGHT);
        tot.setSpacingBefore(8);
        if (!d.lineas().isEmpty()) {
            filaTotal(tot, "Subtotal", d.subtotal(), F_NORMAL);
        }
        if (d.transporte() != null && d.transporte().signum() > 0) {
            filaTotal(tot, "Transporte", d.transporte(), F_NORMAL);
        }
        if (d.descuento() != null && d.descuento().signum() > 0) {
            filaTotal(tot, "Descuento", d.descuento().negate(), F_NORMAL);
        }
        filaTotal(tot, "TOTAL", v.total(), F_TOTAL);
        doc.add(tot);

        if (d.credito() != null) {
            Paragraph cr = new Paragraph("Venta a crédito: saldo " + bs(d.credito().saldo()) + " con vencimiento el "
                + d.credito().fechaVencimiento().format(FECHA) + ".", F_NEGRITA);
            cr.setSpacingBefore(10);
            doc.add(cr);
        }

        PdfPTable firmas = new PdfPTable(new float[] {1f, 0.3f, 1f});
        firmas.setWidthPercentage(80);
        firmas.setSpacingBefore(60);
        String[] etq = {"Entregué conforme", "Recibí conforme (nombre y CI)"};
        for (int k = 0; k < etq.length; k++) {
            if (k > 0) {
                firmas.addCell(celda(null, Rectangle.NO_BORDER));
            }
            PdfPCell fc = new PdfPCell(new Phrase(etq[k], F_SUAVE));
            fc.setBorder(Rectangle.TOP);
            fc.setHorizontalAlignment(Element.ALIGN_CENTER);
            fc.setPaddingTop(4);
            firmas.addCell(fc);
        }
        doc.add(firmas);

        Paragraph pie = new Paragraph("Documento interno sin valor fiscal · Impreso por: " + impresoPor + " · "
            + cuando.format(FECHA_HORA), F_SUAVE);
        pie.setSpacingBefore(28);
        doc.add(pie);
        doc.close();
        return out.toByteArray();
    }

    private static void filaTotal(PdfPTable t, String etq, BigDecimal v, Font f) {
        PdfPCell a = celda(new Phrase(etq, f), Rectangle.NO_BORDER);
        a.setHorizontalAlignment(Element.ALIGN_RIGHT);
        a.setPadding(3);
        t.addCell(a);
        PdfPCell b = celda(new Phrase(bs(v), f), Rectangle.NO_BORDER);
        b.setHorizontalAlignment(Element.ALIGN_RIGHT);
        b.setPadding(3);
        t.addCell(b);
    }

    private static String texto(String s) {
        return s == null || s.isBlank() ? "—" : s;
    }
}
