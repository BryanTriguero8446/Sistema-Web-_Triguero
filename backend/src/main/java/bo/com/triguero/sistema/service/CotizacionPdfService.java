package bo.com.triguero.sistema.service;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

import org.springframework.stereotype.Service;

import com.lowagie.text.Chunk;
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

import bo.com.triguero.sistema.dto.CotizacionDtos.CotizacionDetalle;
import bo.com.triguero.sistema.dto.CotizacionDtos.LineaDetalle;

/** Documento PDF de la cotizacion para enviar al cliente (CU09, paso 5). */
@Service
public class CotizacionPdfService {

    static final Color TINTA = new Color(0x1f, 0x23, 0x28);
    static final Color SUAVE = new Color(0x6b, 0x71, 0x78);
    static final Color ACENTO = new Color(0xb4, 0x53, 0x1f);
    static final Color LINEA = new Color(0xe6, 0xe2, 0xda);
    static final Color FONDO = new Color(0xf6, 0xf4, 0xf0);

    static final Font F_MARCA = new Font(Font.HELVETICA, 16, Font.BOLD, TINTA);
    static final Font F_TITULO = new Font(Font.HELVETICA, 13, Font.BOLD, ACENTO);
    static final Font F_NORMAL = new Font(Font.HELVETICA, 9.5f, Font.NORMAL, TINTA);
    static final Font F_NEGRITA = new Font(Font.HELVETICA, 9.5f, Font.BOLD, TINTA);
    static final Font F_SUAVE = new Font(Font.HELVETICA, 8.5f, Font.NORMAL, SUAVE);
    static final Font F_CAB = new Font(Font.HELVETICA, 8, Font.BOLD, SUAVE);
    static final Font F_TOTAL = new Font(Font.HELVETICA, 12, Font.BOLD, TINTA);

    static final DateTimeFormatter FECHA = DateTimeFormatter.ofPattern("dd/MM/yyyy");
    static final DateTimeFormatter FECHA_HORA = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm");

    static String bs(BigDecimal v) {
        return "Bs " + numero(v, "#,##0.00");
    }

    static String numero(BigDecimal v, String patron) {
        DecimalFormatSymbols s = new DecimalFormatSymbols(new Locale("es", "BO"));
        s.setDecimalSeparator(',');
        s.setGroupingSeparator('.');
        return new DecimalFormat(patron, s).format(v == null ? BigDecimal.ZERO : v);
    }

    private static String medida(LineaDetalle l) {
        return switch (l.tipoMedida()) {
            case "M2" -> numero(l.medidaSolicitada(), "#,##0.##") + " m²";
            case "ML" -> numero(l.medidaSolicitada(), "#,##0.##") + " ml";
            default -> "—";
        };
    }

    public byte[] generar(CotizacionDetalle c) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Document doc = new Document(PageSize.LETTER, 48, 48, 44, 44);
        PdfWriter.getInstance(doc, out);
        doc.addTitle("Cotizacion " + c.nroCotizacion());
        doc.addCreator("Distribuidora Triguero");
        doc.open();

        // Cabecera: empresa a la izquierda, datos del documento a la derecha.
        PdfPTable cab = new PdfPTable(new float[] {1.2f, 1f});
        cab.setWidthPercentage(100);
        PdfPCell emp = celda(null, Rectangle.NO_BORDER);
        emp.addElement(new Paragraph("Distribuidora Triguero", F_MARCA));
        emp.addElement(new Paragraph("Materiales de construcción · El Alto, La Paz", F_SUAVE));
        cab.addCell(emp);

        PdfPCell doc1 = celda(null, Rectangle.NO_BORDER);
        Paragraph t = new Paragraph("COTIZACIÓN", F_TITULO);
        t.setAlignment(Element.ALIGN_RIGHT);
        doc1.addElement(t);
        Paragraph nro = new Paragraph(c.nroCotizacion(), F_NEGRITA);
        nro.setAlignment(Element.ALIGN_RIGHT);
        doc1.addElement(nro);
        cab.addCell(doc1);
        doc.add(cab);
        doc.add(separador());

        // Datos generales.
        PdfPTable datos = new PdfPTable(new float[] {1f, 1f});
        datos.setWidthPercentage(100);
        datos.setSpacingBefore(10);
        datos.addCell(par("Cliente", c.cliente() == null ? "Consulta de mostrador" : c.cliente().nombre()));
        datos.addCell(par("Fecha de emisión", c.fecha().format(FECHA_HORA)));
        datos.addCell(par("CI / NIT", c.cliente() == null || c.cliente().ciNit() == null ? "—" : c.cliente().ciNit()));
        datos.addCell(par("Válida hasta", c.validaHasta().format(FECHA_HORA)));
        datos.addCell(par("Teléfono", c.cliente() == null || c.cliente().telefono() == null ? "—" : c.cliente().telefono()));
        datos.addCell(par("Atendido por", c.vendedor()));
        doc.add(datos);

        // Detalle.
        PdfPTable tabla = new PdfPTable(new float[] {0.4f, 3.2f, 1.1f, 1.1f, 1.2f, 1.3f});
        tabla.setWidthPercentage(100);
        tabla.setSpacingBefore(16);
        tabla.setHeaderRows(1);
        String[] titulos = {"N.º", "PRODUCTO", "MEDIDA", "CANTIDAD", "P. UNITARIO", "SUBTOTAL"};
        for (int i = 0; i < titulos.length; i++) {
            PdfPCell h = new PdfPCell(new Phrase(titulos[i], F_CAB));
            h.setBackgroundColor(FONDO);
            h.setBorder(Rectangle.BOTTOM);
            h.setBorderColor(LINEA);
            h.setPadding(6);
            h.setHorizontalAlignment(i >= 2 ? Element.ALIGN_RIGHT : Element.ALIGN_LEFT);
            tabla.addCell(h);
        }
        int n = 0;
        for (LineaDetalle l : c.lineas()) {
            n++;
            tabla.addCell(fila(String.valueOf(n), Element.ALIGN_LEFT, F_SUAVE));
            PdfPCell prod = fila(null, Element.ALIGN_LEFT, F_NORMAL);
            Paragraph pp = new Paragraph(l.producto(), F_NORMAL);
            prod.addElement(pp);
            prod.addElement(new Paragraph(l.codigo(), F_SUAVE));
            tabla.addCell(prod);
            tabla.addCell(fila(medida(l), Element.ALIGN_RIGHT, F_NORMAL));
            tabla.addCell(fila(numero(l.cantidad(), "#,##0.##") + " " + l.unidad(), Element.ALIGN_RIGHT, F_NEGRITA));
            tabla.addCell(fila(bs(l.precioUnitario()), Element.ALIGN_RIGHT, F_NORMAL));
            tabla.addCell(fila(bs(l.subtotal()), Element.ALIGN_RIGHT, F_NORMAL));
        }
        doc.add(tabla);

        // Subtotal y transporte (si corresponde).
        if (c.costoTransporte() != null && c.costoTransporte().signum() > 0) {
            PdfPTable st = new PdfPTable(new float[] {3f, 1.2f});
            st.setWidthPercentage(100);
            st.setSpacingBefore(6);
            String destino = c.transporte().stream().map(tramo -> tramo.descripcion()).filter(d -> d != null && !d.isBlank())
                .reduce((a, b) -> a + ", " + b).map(d -> " (" + d + ")").orElse("");
            for (String[] f : new String[][] {
                {"Subtotal productos", bs(c.subtotalProductos())},
                {"Transporte" + destino, bs(c.costoTransporte())}}) {
                PdfPCell a = celda(new Phrase(f[0], F_NORMAL), Rectangle.NO_BORDER);
                a.setHorizontalAlignment(Element.ALIGN_RIGHT);
                st.addCell(a);
                PdfPCell b = celda(new Phrase(f[1], F_NORMAL), Rectangle.NO_BORDER);
                b.setHorizontalAlignment(Element.ALIGN_RIGHT);
                st.addCell(b);
            }
            doc.add(st);
        }

        // Total.
        PdfPTable tot = new PdfPTable(new float[] {3f, 1.2f});
        tot.setWidthPercentage(100);
        tot.setSpacingBefore(6);
        PdfPCell et = celda(new Phrase("TOTAL", F_NEGRITA), Rectangle.TOP);
        et.setHorizontalAlignment(Element.ALIGN_RIGHT);
        et.setBorderColor(TINTA);
        et.setPaddingTop(8);
        tot.addCell(et);
        PdfPCell vt = celda(new Phrase(bs(c.total()), F_TOTAL), Rectangle.TOP);
        vt.setHorizontalAlignment(Element.ALIGN_RIGHT);
        vt.setBorderColor(TINTA);
        vt.setPaddingTop(8);
        tot.addCell(vt);
        doc.add(tot);

        // Condiciones (RN-12, RN-13).
        Paragraph cond = new Paragraph();
        cond.setSpacingBefore(24);
        cond.add(new Chunk("Condiciones\n", F_NEGRITA));
        cond.add(new Chunk("• Precios en bolivianos, válidos por 24 horas (hasta el " + c.validaHasta().format(FECHA_HORA)
            + ") debido a la variación del tipo de cambio. Vencido el plazo, los precios se actualizan.\n", F_SUAVE));
        cond.add(new Chunk("• Las cantidades calculadas por m² o metro lineal se redondean hacia arriba a la unidad de venta.\n", F_SUAVE));
        cond.add(new Chunk("• La disponibilidad de stock se confirma al momento de la venta.", F_SUAVE));
        doc.add(cond);

        doc.close();
        return out.toByteArray();
    }

    static Paragraph separador() {
        Paragraph p = new Paragraph(" ");
        PdfPTable l = new PdfPTable(1);
        l.setWidthPercentage(100);
        PdfPCell c = new PdfPCell();
        c.setBorder(Rectangle.BOTTOM);
        c.setBorderColor(ACENTO);
        c.setBorderWidth(1.5f);
        c.setFixedHeight(6);
        l.addCell(c);
        p.add(l);
        return p;
    }

    static PdfPCell celda(Phrase f, int borde) {
        PdfPCell c = f == null ? new PdfPCell() : new PdfPCell(f);
        c.setBorder(borde);
        c.setPadding(2);
        return c;
    }

    static PdfPCell par(String etiqueta, String valor) {
        PdfPCell c = new PdfPCell();
        c.setBorder(Rectangle.NO_BORDER);
        c.setPaddingBottom(5);
        Paragraph p = new Paragraph();
        p.add(new Chunk(etiqueta + ": ", F_SUAVE));
        p.add(new Chunk(valor, F_NORMAL));
        c.addElement(p);
        return c;
    }

    static PdfPCell fila(String texto, int alineacion, Font f) {
        PdfPCell c = texto == null ? new PdfPCell() : new PdfPCell(new Phrase(texto, f));
        c.setBorder(Rectangle.BOTTOM);
        c.setBorderColor(LINEA);
        c.setPadding(6);
        c.setHorizontalAlignment(alineacion);
        c.setVerticalAlignment(Element.ALIGN_MIDDLE);
        return c;
    }
}
