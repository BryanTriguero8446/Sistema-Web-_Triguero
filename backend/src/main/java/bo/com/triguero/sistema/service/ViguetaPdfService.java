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
import static bo.com.triguero.sistema.service.CotizacionPdfService.F_TOTAL;
import static bo.com.triguero.sistema.service.CotizacionPdfService.LINEA;
import static bo.com.triguero.sistema.service.CotizacionPdfService.TINTA;
import static bo.com.triguero.sistema.service.CotizacionPdfService.bs;
import static bo.com.triguero.sistema.service.CotizacionPdfService.celda;
import static bo.com.triguero.sistema.service.CotizacionPdfService.fila;
import static bo.com.triguero.sistema.service.CotizacionPdfService.numero;
import static bo.com.triguero.sistema.service.CotizacionPdfService.par;
import static bo.com.triguero.sistema.service.CotizacionPdfService.separador;

import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.util.List;

import org.springframework.stereotype.Service;

import com.lowagie.text.Chunk;
import com.lowagie.text.Document;
import com.lowagie.text.Element;
import com.lowagie.text.PageSize;
import com.lowagie.text.Paragraph;
import com.lowagie.text.Phrase;
import com.lowagie.text.Rectangle;
import com.lowagie.text.pdf.PdfPCell;
import com.lowagie.text.pdf.PdfPTable;
import com.lowagie.text.pdf.PdfWriter;

import bo.com.triguero.sistema.dto.ViguetaDtos.ItemResultado;
import bo.com.triguero.sistema.dto.ViguetaDtos.ViguetaDetalle;

/**
 * PDF de la cotizacion de viguetas para el cliente: muestra los precios finales
 * (con transporte y servicios ya prorrateados) y nunca los datos internos
 * (precio de fabrica, descuentos ni ganancia).
 */
@Service
public class ViguetaPdfService {

    public byte[] generar(ViguetaDetalle c) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Document doc = new Document(PageSize.LETTER, 48, 48, 44, 44);
        PdfWriter.getInstance(doc, out);
        doc.addTitle("Cotizacion " + c.nroCotizacion());
        doc.addCreator("Distribuidora Triguero");
        doc.open();

        PdfPTable cab = new PdfPTable(new float[] {1.2f, 1f});
        cab.setWidthPercentage(100);
        PdfPCell emp = celda(null, Rectangle.NO_BORDER);
        emp.addElement(new Paragraph("Distribuidora Triguero", F_MARCA));
        emp.addElement(new Paragraph("Viguetas, plastoformo y casetones · El Alto, La Paz", F_SUAVE));
        cab.addCell(emp);
        PdfPCell der = celda(null, Rectangle.NO_BORDER);
        Paragraph t = new Paragraph("COTIZACIÓN DE VIGUETAS", F_TITULO);
        t.setAlignment(Element.ALIGN_RIGHT);
        der.addElement(t);
        Paragraph nro = new Paragraph(c.nroCotizacion(), F_NEGRITA);
        nro.setAlignment(Element.ALIGN_RIGHT);
        der.addElement(nro);
        cab.addCell(der);
        doc.add(cab);
        doc.add(separador());

        PdfPTable datos = new PdfPTable(new float[] {1f, 1f});
        datos.setWidthPercentage(100);
        datos.setSpacingBefore(10);
        datos.addCell(par("Cliente", c.cliente() == null ? "—" : c.cliente().nombre()));
        datos.addCell(par("Fecha de emisión", c.fecha().format(FECHA_HORA)));
        datos.addCell(par("Celular", c.cliente() == null || c.cliente().telefono() == null ? "—" : c.cliente().telefono()));
        datos.addCell(par("Válida hasta", c.validaHasta().format(FECHA_HORA)));
        datos.addCell(par("Fabricante", c.empresaVigueta() != null ? c.empresaVigueta()
            : (c.empresaPlastoformo() == null ? "—" : c.empresaPlastoformo())));
        datos.addCell(par("Atendido por", c.vendedor()));
        doc.add(datos);

        List<ItemResultado> items = c.calculo().items();
        List<ItemResultado> vig = items.stream().filter(i -> "VIGUETA".equals(i.tipo())).toList();
        List<ItemResultado> pla = items.stream().filter(i -> "PLASTOFORMO".equals(i.tipo())).toList();
        List<ItemResultado> cas = items.stream().filter(i -> "CASETON".equals(i.tipo())).toList();

        if (!vig.isEmpty()) {
            doc.add(titulo("Viguetas"));
            // Sin metros lineales ni precio por metro. Por linea: aceros de cada
            // vigueta (segun la serie), precio unitario de la vigueta (largo x precio
            // por metro, con transporte y gastos incluidos) y total de la linea.
            PdfPTable tb = tabla(new float[] {0.85f, 0.85f, 1.05f, 0.75f, 1.2f, 1.3f},
                "CANTIDAD", "MEDIDA", "SERIE", "ACEROS", "P. UNITARIO", "TOTAL");
            BigDecimal totalVig = BigDecimal.ZERO;
            for (ItemResultado i : vig) {
                tb.addCell(fila(numero(i.cantidad(), "#,##0.##"), Element.ALIGN_RIGHT, F_NORMAL));
                tb.addCell(fila(numero(i.medida(), "#,##0.00") + " m", Element.ALIGN_RIGHT, F_NORMAL));
                tb.addCell(fila(i.serie(), Element.ALIGN_LEFT, F_NEGRITA));
                tb.addCell(fila(i.aceros() == null ? "—" : String.valueOf(i.aceros()), Element.ALIGN_RIGHT, F_NORMAL));
                BigDecimal unitario = i.cantidad().signum() == 0 ? BigDecimal.ZERO
                    : i.subtotalFinal().divide(i.cantidad(), 2, java.math.RoundingMode.HALF_UP);
                tb.addCell(fila(bs(unitario), Element.ALIGN_RIGHT, F_NORMAL));
                tb.addCell(fila(bs(i.subtotalFinal()), Element.ALIGN_RIGHT, F_NORMAL));
                totalVig = totalVig.add(i.subtotalFinal());
            }
            if (vig.size() > 1) {
                PdfPCell et = fila("Total viguetas", Element.ALIGN_RIGHT, F_NEGRITA);
                et.setColspan(5);
                tb.addCell(et);
                tb.addCell(fila(bs(totalVig), Element.ALIGN_RIGHT, F_NEGRITA));
            }
            doc.add(tb);
        }
        bloques(doc, "Plastoformo", pla);
        bloques(doc, "Casetones", cas);

        PdfPTable tot = new PdfPTable(new float[] {3f, 1.2f});
        tot.setWidthPercentage(100);
        tot.setSpacingBefore(14);
        PdfPCell et = celda(new Phrase("TOTAL", F_NEGRITA), Rectangle.TOP);
        et.setHorizontalAlignment(Element.ALIGN_RIGHT);
        et.setBorderColor(TINTA);
        et.setPaddingTop(8);
        tot.addCell(et);
        PdfPCell vt = celda(new Phrase(bs(c.calculo().precioFinal()), F_TOTAL), Rectangle.TOP);
        vt.setHorizontalAlignment(Element.ALIGN_RIGHT);
        vt.setBorderColor(TINTA);
        vt.setPaddingTop(8);
        tot.addCell(vt);
        doc.add(tot);

        Paragraph cond = new Paragraph();
        cond.setSpacingBefore(22);
        cond.add(new Chunk("Condiciones\n", F_NEGRITA));
        if (c.calculo().totalGastos().signum() > 0) {
            cond.add(new Chunk("• Los precios incluyen transporte y servicios de entrega.\n", F_SUAVE));
        }
        cond.add(new Chunk("• Precios en bolivianos, válidos por 24 horas (hasta el "
            + c.validaHasta().format(FECHA_HORA) + ") debido a la variación del tipo de cambio.\n", F_SUAVE));
        cond.add(new Chunk("• Para programar la producción se requiere un adelanto.", F_SUAVE));
        if (c.observacion() != null) {
            cond.add(new Chunk("\n\nObservaciones: ", F_NEGRITA));
            cond.add(new Chunk(c.observacion(), F_NORMAL));
        }
        doc.add(cond);

        doc.close();
        return out.toByteArray();
    }

    private static Paragraph titulo(String texto) {
        Paragraph p = new Paragraph(texto.toUpperCase(), new com.lowagie.text.Font(
            com.lowagie.text.Font.HELVETICA, 9.5f, com.lowagie.text.Font.BOLD, ACENTO));
        p.setSpacingBefore(14);
        p.setSpacingAfter(4);
        return p;
    }

    private static PdfPTable tabla(float[] anchos, String... titulos) {
        PdfPTable tb = new PdfPTable(anchos);
        tb.setWidthPercentage(100);
        tb.setHeaderRows(1);
        for (int i = 0; i < titulos.length; i++) {
            PdfPCell h = new PdfPCell(new Phrase(titulos[i], F_CAB));
            h.setBackgroundColor(FONDO);
            h.setBorder(Rectangle.BOTTOM);
            h.setBorderColor(LINEA);
            h.setPadding(6);
            h.setHorizontalAlignment("SERIE".equals(titulos[i]) || "TIPO".equals(titulos[i]) ? Element.ALIGN_LEFT : Element.ALIGN_RIGHT);
            tb.addCell(h);
        }
        return tb;
    }

    private static void bloques(Document doc, String nombre, List<ItemResultado> items) {
        if (items.isEmpty()) {
            return;
        }
        doc.add(titulo(nombre));
        // Columna TIPO solo si algun item tiene tipo de complemento.
        boolean conTipo = items.stream().anyMatch(i -> i.complemento() != null);
        PdfPTable tb = conTipo
            ? tabla(new float[] {0.8f, 1.5f, 0.8f, 0.8f, 0.8f, 1.2f, 1.3f},
                "CANTIDAD", "TIPO", "ALTO (m)", "ANCHO (m)", "LARGO (m)", "PRECIO UNIT.", "SUBTOTAL")
            : tabla(new float[] {0.8f, 0.8f, 0.8f, 0.8f, 1.2f, 1.3f},
                "CANTIDAD", "ALTO (m)", "ANCHO (m)", "LARGO (m)", "PRECIO UNIT.", "SUBTOTAL");
        for (ItemResultado i : items) {
            tb.addCell(fila(numero(i.cantidad(), "#,##0.##"), Element.ALIGN_RIGHT, F_NORMAL));
            if (conTipo) {
                tb.addCell(fila(i.complemento() == null ? "—" : i.complemento(), Element.ALIGN_LEFT, F_NORMAL));
            }
            tb.addCell(fila(numero(i.alto(), "0.00#"), Element.ALIGN_RIGHT, F_NORMAL));
            tb.addCell(fila(numero(i.ancho(), "0.00#"), Element.ALIGN_RIGHT, F_NORMAL));
            tb.addCell(fila(numero(i.largo(), "0.00#"), Element.ALIGN_RIGHT, F_NORMAL));
            tb.addCell(fila(bs(i.precioUnitarioFinal()), Element.ALIGN_RIGHT, F_NORMAL));
            tb.addCell(fila(bs(i.subtotalFinal()), Element.ALIGN_RIGHT, F_NORMAL));
        }
        doc.add(tb);
    }

    static BigDecimal nz(BigDecimal v) {
        return v == null ? BigDecimal.ZERO : v;
    }
}
