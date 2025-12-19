using { sap.most.poc as my } from '../db/schema';

service CatalogService {
    // Read-only for Dropdowns
    @readonly entity Plants as projection on my.Plants;
    @readonly entity Users as projection on my.Users;

    // Core Entities
    entity WorkSessions as projection on my.WorkSessions;
    entity SubTasks as projection on my.SubTasks;
    
    // NEW: Expose the S/4HANA Replica (Renamed from MockHANATable)
    entity S4HANA_Confirmations as projection on my.S4HANA_Confirmations;

    // Actions
    action AnalyzeSession(sessionID: UUID, fullTranscript: String) returns {
        status: String;
        processedItems: Integer;
    };

    action SyncToHANA(sessionID: UUID) returns {
        status: String;
        syncedCount: Integer;
    };

    action DeleteSession(sessionID: UUID) returns { 
        status: String; 
    };

    action AskCopilot(sessionID: UUID, userQuery: String) returns {
        response: LargeString;
    };
}