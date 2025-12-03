namespace my.most;
using { managed, cuid } from '@sap/cds/common';

// --- 1. MASTER DATA ---
entity Plants {
    key code : String(10); // e.g. "MM-CH"
    name     : String(50);
}

entity Users {
    key username : String(50);
    password     : String(50);
    defaultPlant : Association to Plants;
}

// --- 2. TRANSACTIONAL DATA ---
entity VoiceSessions : managed, cuid {
    title       : String(100);
    status      : String enum { Draft; Approved; Synced };
    plant_code  : String(10); // Linked to Plant
    items       : Composition of many RoutingRows on items.session = $self;
}

entity RoutingRows : managed, cuid {
    session         : Association to VoiceSessions;
    description     : String(5000);
    moveType        : String(10);
    
    // Time Data
    actualTime      : Decimal(10,2);
    standardTime    : Decimal(10,2);
    variance        : Decimal(10,2);

    // MOST Parameters
    param_A1_Index    : Integer; 
    param_B1_Index    : Integer;
    param_G1_Index    : Integer;
    param_MAA_Index   : Integer;
    param_XBB_Index   : Integer;
    param_IPP_Index   : Integer;
    param_AA_Index    : Integer;
    
    tool_Code         : String(5);
    param_T_Index     : Integer;     
    param_ToolA2_Index: Integer;     
    param_ToolB2_Index: Integer;
    param_ToolP2_Index: Integer;
    param_ToolA3_Index: Integer;

    workContentTime   : Decimal(10,2); // TMU
}

// --- 3. MOCK S/4HANA ---
entity MockS4Routings : managed {
    key routingGroup : String(10);
    key counter      : String(10);
    material         : String(40);
    plant            : String(4);
    laborTime        : Decimal(10,2);
}