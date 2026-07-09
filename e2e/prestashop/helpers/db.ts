import mysql from 'mysql2/promise';
import { config } from './env';

/** Jednorázové připojení k DB dev stacku, spustí callback, zavře. */
export async function withConnection<T>(fn: (conn: mysql.Connection) => Promise<T>): Promise<T> {
  const conn = await mysql.createConnection(config.db);
  try {
    return await fn(conn);
  } finally {
    await conn.end();
  }
}

export interface PacketeryOrderRow {
  id_order: number;
  id_carrier: number;
  id_branch: number | null;
  is_ad: number;
  tracking_number: string | null;
  consign_password: string | null;
  consign_password_processed: string | null;
  length: number | null;
  width: number | null;
  height: number | null;
  claim_id: string | null;
  claim_password: string | null;
}

/** Vrátí řádek ps_packetery_order pro objednávku, nebo null. */
export async function getPacketeryOrder(orderId: number): Promise<PacketeryOrderRow | null> {
  return withConnection(async (conn) => {
    const [rows] = await conn.query<mysql.RowDataPacket[]>(
      'SELECT id_order, id_carrier, id_branch, is_ad, tracking_number, consign_password, consign_password_processed, length, width, height, claim_id, claim_password FROM ps_packetery_order WHERE id_order = ?',
      [orderId],
    );
    return (rows[0] as PacketeryOrderRow) ?? null;
  });
}

/**
 * Naseeduje poslední packet status = Delivered(7) pro objednávku (packet_id = tracking_number).
 * Nutné pro create-return eligibilitu — reálný Delivered ze stage API na čerstvé zásilce nedostaneme.
 */
export async function injectDeliveredStatus(orderId: number, trackingNumber: string): Promise<void> {
  await withConnection(async (conn) => {
    await conn.execute(
      `INSERT INTO ps_packetery_packet_status (id_order, packet_id, event_datetime, status_code, status_text)
       VALUES (?, ?, NOW(), 7, 'Delivered')`,
      [orderId, trackingNumber],
    );
  });
}

/**
 * Označí objednávku jako podanou (dummy tracking_number + exported=1), bez vratky.
 * Pro create-return eligibilitu bez reálného stage submitu (gate kontroluje jen přítomnost
 * tracking + Delivered, ne pravost čísla).
 */
export async function markSubmitted(orderId: number, trackingNumber: string): Promise<void> {
  await withConnection(async (conn) => {
    await conn.execute(
      'UPDATE ps_packetery_order SET tracking_number = ?, exported = 1 WHERE id_order = ?',
      [trackingNumber, orderId],
    );
  });
}

/**
 * Nastaví objednávce dummy podanou zásilku + existující vratku (bez volání API) — pro
 * viditelnost/search testy (A4, H). Storno takové vratky přes API nedělat (fake claim) —
 * v cleanupu čistit přes resetFixture (DB).
 */
export async function setClaimFixture(
  orderId: number,
  trackingNumber: string,
  claimId: string,
  claimPassword: string,
): Promise<void> {
  await withConnection(async (conn) => {
    await conn.execute(
      'UPDATE ps_packetery_order SET tracking_number = ?, exported = 1, claim_id = ?, claim_password = ? WHERE id_order = ?',
      [trackingNumber, claimId, claimPassword, orderId],
    );
  });
}

/**
 * Smaže naseedované packet statusy objednávky. V cleanupu nutné před UI storno zásilky —
 * dokud je poslední status Delivered, modul u zásilky NEzobrazí tlačítko Cancel packet.
 */
export async function clearPacketStatus(orderId: number): Promise<void> {
  await withConnection(async (conn) => {
    await conn.execute('DELETE FROM ps_packetery_packet_status WHERE id_order = ?', [orderId]);
  });
}

/**
 * Vrátí fixture do clean pre-submit stavu (tracking + consign password NULL, exported=0).
 * Volá se v setupu i teardownu — fixture jen RESETUJE, nestaví (plán R4).
 * `exported=0` zrcadlí OrderRepository::clearTrackingNumber (cancel) — submit nastaví exported=1,
 * a bez resetu by tlačítko Post parcel na dalším běhu zůstalo skryté.
 */
export async function resetFixture(orderId: number): Promise<void> {
  await withConnection(async (conn) => {
    await conn.execute(
      'UPDATE ps_packetery_order SET tracking_number = NULL, exported = 0, consign_password = NULL, consign_password_processed = NULL, claim_id = NULL, claim_password = NULL WHERE id_order = ?',
      [orderId],
    );
  });
}

/** Nejvyšší id_order — marker pro detekci nově vytvořené objednávky v e2e běhu. */
export async function getMaxOrderId(): Promise<number> {
  return withConnection(async (conn) => {
    const [rows] = await conn.query<mysql.RowDataPacket[]>('SELECT COALESCE(MAX(id_order),0) AS m FROM ps_orders');
    return Number(rows[0].m);
  });
}

export interface PacketeryLogRow {
  id: number;
  order_id: number | null;
  status: string;
  action: string;
  date: string;
}

/** Poslední log záznam dané akce pro objednávku (action ∈ packet-sending|packet-cancelling|packet-info). */
export async function getLatestLog(orderId: number, action: string): Promise<PacketeryLogRow | null> {
  return withConnection(async (conn) => {
    const [rows] = await conn.query<mysql.RowDataPacket[]>(
      'SELECT id, order_id, status, action, date FROM ps_packetery_log WHERE order_id = ? AND action = ? ORDER BY id DESC LIMIT 1',
      [orderId, action],
    );
    return (rows[0] as PacketeryLogRow) ?? null;
  });
}
