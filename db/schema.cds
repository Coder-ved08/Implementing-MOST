namespace sap.most.poc;

using { managed, cuid } from '@sap/cds/common';

// 1. PLANTS & USERS
entity Plants {
    key code : String(4);
    name     : String(50);
}

entity Users {
    key username : String(20);
    password     : String(20);
    plantCode    : String(4);
    role         : String(10);
}

// 2. CORE WORK SESSIONS
entity WorkSessions : cuid, managed {
    sessionName       : String(100);
    inputType         : String(20);
    fullTranscript    : LargeString;
    totalStandardTime : Decimal(10, 2);
    status            : String(20) default 'DRAFT';
    sessionDate       : DateTime;
    plant             : String(4);
    createdBy         : String(20);
}

entity SubTasks : cuid, managed {
    parent           : Association to WorkSessions;
    sequenceNo       : Integer;
    description      : String(500);
    moveType         : String(10);
    variant          : String(50);
    parameterIndices : LargeString; 
    totalTMU         : Integer;
    standardSeconds  : Decimal(10, 2);
    aiReasoning      : String(200);
}

// 3. NEW: S/4HANA REPLICA TABLE (Mimics table 'AFRU' - Order Confirmations)
entity S4HANA_Confirmations : cuid, managed {
    ConfirmationID  : String(10);   // e.g., 00405912
    OrderID         : String(12);   // e.g., 10049210
    Operation       : String(4);    // e.g., 0010
    WorkCenter      : String(10);   // e.g., PUNE-ASM
    Plant           : String(4);    // e.g., 1001
    ActivityType    : String(10);   // LABOR_MOST
    YieldQty        : Decimal(10,3);
    StandardValue   : Decimal(10,3); // The Time
    Unit            : String(3);    // S
    PostingDate     : Date;
    HeaderText      : String(100);
}