export interface Verified { status: 'success' | 'failed' | 'pending'; amount: number; currency: string; fee: number; channel: string }
export interface PaymentProvider {
  name: 'paystack' | 'sandbox'
  initialize(i: { reference: string; email: string; amount: number; callbackUrl: string; orderCode: string }): Promise<{ url: string }>
  verify(reference: string): Promise<Verified>
  refund(reference: string, amount: number, refundId: string): Promise<{ providerRef: string }>
  refundStatus(providerRef: string): Promise<'processing' | 'completed' | 'failed'>
  /** Successful provider transactions for daily reconciliation. */
  list(from: Date, to: Date): Promise<{ reference: string; amount: number }[]>
  signatureValid(raw: string, signature: string): boolean
}
