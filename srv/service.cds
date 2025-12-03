using my.most as db from '../db/schema';

service MostService {
    entity Sessions as projection on db.VoiceSessions;
    entity RoutingRows as projection on db.RoutingRows;
    entity S4Routings as projection on db.MockS4Routings;

    // 1. Multimodal Analysis (Voice/Text/Files)
    action analyzeStep(
        sessionID: UUID, 
        text: String, 
        actualTime: Decimal, 
        fileData: LargeString, 
        mimeType: String
    ) returns String;

    // 2. Stopwatch Update
    action updateRowTime(rowID: UUID, actualTime: Decimal) returns String;

    // 3. SAP Sync
    action syncToSAP(sessionID: UUID) returns String;
}