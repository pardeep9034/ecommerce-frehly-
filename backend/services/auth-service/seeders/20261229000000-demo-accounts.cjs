'use strict';

const bcrypt = require('bcryptjs');
const { randomUUID } = require('crypto');

module.exports = {

    async up(queryInterface) {

        await queryInterface.bulkInsert(
            "auth_users",
            [
                {
                    uuid: randomUUID(),

                    first_name: "Demo",

                    last_name: "Customer",

                    phone: "9000000001",

                    email: "demo.customer@example.com",

                    password_hash: await bcrypt.hash(
                        "Customer@123",
                        12
                    ),

                    role: "CUSTOMER",

                    phone_verified: true,

                    email_verified: true,

                    is_active: true,
                    
                    profile_complete: true,

                    auth_provider: "LOCAL",

                    created_at: new Date(),

                    updated_at: new Date()
                    
                },
                {
                    uuid: randomUUID(),

                    first_name: "Demo",

                    last_name: "Rider",

                    phone: "9000000002",

                    email: "demo.rider@example.com",

                    password_hash: await bcrypt.hash(
                        "Rider@123",
                        12
                    ),

                    role: "DELIVERY_PARTNER",

                    phone_verified: true,

                    email_verified: true,

                    is_active: true,
                    
                    profile_complete: true,

                    auth_provider: "LOCAL",

                    created_at: new Date(),

                    updated_at: new Date()
                    
                },
                {
                    uuid: randomUUID(),

                    first_name: "Demo",

                    last_name: "Staff",

                    phone: "9000000003",

                    email: "demo.staff@example.com",

                    password_hash: await bcrypt.hash(
                        "Staff@123",
                        12
                    ),

                    role: "OPS_STAFF",
                    warehouse_id: 1,

                    phone_verified: true,

                    email_verified: true,

                    is_active: true,
                    
                    profile_complete: true,

                    auth_provider: "LOCAL",

                    created_at: new Date(),

                    updated_at: new Date()
                    
                },
                {
                    uuid: randomUUID(),

                    first_name: "Demo",

                    last_name: "Manager",

                    phone: "9000000004",

                    email: "demo.manager@example.com",

                    password_hash: await bcrypt.hash(
                        "Manager@123",
                        12
                    ),

                    role: "ADMIN",

                    warehouse_id: 1,

                    phone_verified: true,

                    email_verified: true,

                    is_active: true,
                    
                    profile_complete: true,

                    auth_provider: "LOCAL",

                    created_at: new Date(),

                    updated_at: new Date()
                    
                }
            ],
            {ignoreDuplicates: true}
        );

    },

    async down(queryInterface) {

        await queryInterface.bulkDelete(
            "auth_users",
            {
    phone: ["9000000001", "9000000002", "9000000003", "9000000004"]
}
        );

    }

};