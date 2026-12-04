/**
 * @path Billing.Invoices
 * @tag billing, invoices
 */
public with sharing class InvoiceService {
    public static Decimal total(List<Decimal> amounts) {
        Decimal total = 0;
        for (Decimal amount : amounts) {
            total += amount;
        }
        return total;
    }
}
